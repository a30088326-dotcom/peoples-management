import { Router } from 'express';
import type { RowDataPacket } from 'mysql2';
import { z } from 'zod';
import { db } from '../../lib/db';
import { requireAuth } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { StorageConflictError } from '../../storage/dynamodb';
import { repository } from '../../storage/repository';

const router = Router();

const settlementSchema = z.object({
  amount: z.string().regex(/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/),
  paidOn: z.iso.date(),
  reference: z.string().trim().max(120),
}).strict();

function readJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return null; }
}

function readSettlement(value: unknown) {
  return settlementSchema.safeParse(readJson(value)).data ?? null;
}

function readChecklist(value: unknown): string[] {
  const items = readJson(value);
  return Array.isArray(items) ? items.filter(item => typeof item === 'string') : [];
}

const exitRequestSchema = z.object({
  requestId: z.uuid(),
  employeeId: z.string().trim().min(1).max(36),
  lastWorkingDay: z.iso.date(),
  reason: z.string().trim().min(1).max(2000),
}).strict();

router.use(requireAuth, (req, res, next) => {
  if (req.user?.role !== 'SUPER_ADMIN') {
    res.status(403).json({ success: false, message: 'Super Admin access required.' });
    return;
  }
  next();
});

router.post('/requests', validate(exitRequestSchema), async (req, res, next) => {
  const { requestId, employeeId, lastWorkingDay, reason } = req.body as z.infer<typeof exitRequestSchema>;
  const requestedBy = req.user!.userId;
  const request = { id: requestId, employeeId, requestedBy, lastWorkingDay, reason, status: 'PENDING_APPROVAL' };

  try {
    let saved;
    if (process.env.DATABASE_PROVIDER === 'dynamodb') {
      const store = repository();
      try {
        saved = await store.transaction(async (tx) => {
          const existing = await tx.get('offboarding_exit_requests', { id: requestId });
          if (existing) return existing;

          const employee = await tx.get('employee_information_employees', { id: employeeId });
          if (!employee?.isActive) return undefined;

          return tx.create('offboarding_exit_requests', request);
        });
      } catch (error) {
        if (!(error instanceof StorageConflictError)) throw error;
        saved = await store.get('offboarding_exit_requests', { id: requestId });
        if (!saved) throw error;
      }
    } else {
      await db.execute(
        `INSERT INTO offboarding_exit_requests (id, employeeId, requestedBy, lastWorkingDay, reason, status)
         SELECT ?, employee.id, ?, ?, ?, ?
         FROM employee_information_employees AS employee
         WHERE employee.id = ? AND employee.isActive = 1
         ON DUPLICATE KEY UPDATE id = offboarding_exit_requests.id`,
        [requestId, requestedBy, lastWorkingDay, reason, request.status, employeeId],
      );
      const [rows] = await db.execute<RowDataPacket[]>(
        'SELECT id, employeeId, requestedBy, lastWorkingDay, reason, status FROM offboarding_exit_requests WHERE id = ?',
        [requestId],
      );
      saved = rows[0];
    }

    if (!saved) {
      res.status(404).json({ success: false, message: 'Active employee not found.' });
      return;
    }

    if (saved.requestedBy !== requestedBy || saved.employeeId !== employeeId ||
        saved.lastWorkingDay !== lastWorkingDay || saved.reason !== reason) {
      res.status(409).json({ success: false, message: 'This request ID is already in use.' });
      return;
    }

    res.json({ success: true, data: { id: saved.id, status: saved.status } });
  } catch (error) {
    next(error);
  }
});

router.get('/requests', async (_req, res, next) => {
  try {
    if (process.env.DATABASE_PROVIDER === 'dynamodb') {
      const store = repository();
      const requests = await store.find('offboarding_exit_requests', () => true);
      requests.sort((a, b) =>
        String(b.createdAt).localeCompare(String(a.createdAt)) || String(b.id).localeCompare(String(a.id)),
      );

      const employeeIds = new Set(requests.map(request => request.employeeId));
      const employees = employeeIds.size
        ? await store.find('employee_information_employees', employee => employeeIds.has(employee.id))
        : [];
      const employeesById = new Map(employees.map(employee => [employee.id, employee]));

      const data = requests.map(request => {
        const employee = employeesById.get(request.employeeId);
        const fullName = [employee?.firstName, employee?.lastName].filter(Boolean).join(' ').trim();
        const employeeNo = employee?.employeeNo || employee?.employeeNumber || null;

        return {
          id: request.id,
          employeeId: request.employeeId,
          employeeName: fullName || employee?.callingName || employeeNo || 'Employee',
          employeeNo,
          lastWorkingDay: request.lastWorkingDay,
          reason: request.reason,
          status: request.status,
          clearanceChecklist: readChecklist(request.clearanceChecklist),
          finalSettlement: readSettlement(request.finalSettlement),
        };
      });

      res.json({ success: true, data });
      return;
    }

    const [data] = await db.execute<RowDataPacket[]>(
      `SELECT r.id, r.employeeId,
         COALESCE(NULLIF(TRIM(CONCAT_WS(' ', e.firstName, e.lastName)), ''),
           NULLIF(e.callingName, ''), NULLIF(e.employeeNo, ''),
           NULLIF(e.employeeNumber, ''), 'Employee') AS employeeName,
         COALESCE(NULLIF(e.employeeNo, ''), NULLIF(e.employeeNumber, '')) AS employeeNo,
         r.lastWorkingDay, r.reason, r.status,
         r.clearanceChecklist, r.finalSettlement
       FROM offboarding_exit_requests AS r
       LEFT JOIN employee_information_employees AS e ON e.id = r.employeeId
       ORDER BY r.createdAt DESC, r.id DESC`,
    );

    res.json({ success: true, data: data.map(row => ({
      ...row,
      clearanceChecklist: readChecklist(row.clearanceChecklist),
      finalSettlement: readSettlement(row.finalSettlement),
    })) });
  } catch (error) {
    next(error);
  }
});

const decisionSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED']),
}).strict();

router.patch('/requests/:id/decision', validate(decisionSchema), async (req, res, next) => {
  const requestId = z.uuid().safeParse(req.params.id);
  if (!requestId.success) {
    res.status(400).json({ success: false, message: 'Invalid exit request ID.' });
    return;
  }

  const id = requestId.data;
  const { status } = req.body as z.infer<typeof decisionSchema>;

  try {
    let currentStatus: string | undefined;
    if (process.env.DATABASE_PROVIDER === 'dynamodb') {
      const store = repository();
      try {
        currentStatus = await store.transaction(async tx => {
          const request = await tx.get('offboarding_exit_requests', { id });
          if (request?.status !== 'PENDING_APPROVAL') return request?.status;

          const updated = await tx.replace('offboarding_exit_requests', { ...request, status });
          return updated.status;
        });
      } catch (error) {
        if (!(error instanceof StorageConflictError)) throw error;
        const request = await store.get('offboarding_exit_requests', { id });
        if (request?.status === 'PENDING_APPROVAL') throw error;
        currentStatus = request?.status;
      }
    } else {
      const [result] = await db.execute<import('mysql2').ResultSetHeader>(
        "UPDATE offboarding_exit_requests SET status = ? WHERE id = ? AND status = 'PENDING_APPROVAL'",
        [status, id],
      );
      if (result.affectedRows > 0) {
        currentStatus = status;
      } else {
        const [rows] = await db.execute<RowDataPacket[]>(
          'SELECT status FROM offboarding_exit_requests WHERE id = ?',
          [id],
        );
        currentStatus = rows[0]?.status;
      }
    }

    if (!currentStatus) {
      res.status(404).json({ success: false, message: 'Exit request not found.' });
      return;
    }

    if (currentStatus !== status) {
      res.status(409).json({ success: false, message: 'This exit request is no longer awaiting approval.' });
      return;
    }

    res.json({ success: true, data: { id, status } });
  } catch (error) {
    next(error);
  }
});

const clearanceItem = z.enum([
  'EQUIPMENT_RETURNED',
  'ID_AND_KEYS_RETURNED',
  'ACCESS_REMOVAL_SCHEDULED',
  'FINANCE_REVIEWED',
  'HR_DOCUMENTS_VERIFIED',
]);

const clearanceSchema = z.object({
  clearanceChecklist: z.array(clearanceItem).max(5).transform(items => [...new Set(items)]),
}).strict();

router.patch('/requests/:id/clearance', validate(clearanceSchema), async (req, res, next) => {
  const requestId = z.uuid().safeParse(req.params.id);
  if (!requestId.success) {
    res.status(400).json({ success: false, message: 'Invalid exit request ID.' });
    return;
  }

  const id = requestId.data;
  const { clearanceChecklist } = req.body as z.infer<typeof clearanceSchema>;

  try {
    let currentStatus: string | undefined;

    if (process.env.DATABASE_PROVIDER === 'dynamodb') {
      currentStatus = await repository().transaction(async tx => {
        const request = await tx.get('offboarding_exit_requests', { id });
        if (request?.status !== 'APPROVED') return request?.status;

        await tx.replace('offboarding_exit_requests', { ...request, clearanceChecklist });
        return request.status;
      });
    } else {
      const [result] = await db.execute<import('mysql2').ResultSetHeader>(
        "UPDATE offboarding_exit_requests SET clearanceChecklist = ? WHERE id = ? AND status = 'APPROVED'",
        [JSON.stringify(clearanceChecklist), id],
      );

      currentStatus = 'APPROVED';
      if (result.affectedRows === 0) {
        const [rows] = await db.execute<RowDataPacket[]>(
          'SELECT status FROM offboarding_exit_requests WHERE id = ?',
          [id],
        );
        currentStatus = rows[0]?.status;
      }
    }

    if (!currentStatus) {
      res.status(404).json({ success: false, message: 'Exit request not found.' });
      return;
    }

    if (currentStatus !== 'APPROVED') {
      res.status(409).json({ success: false, message: 'Clearance can only be edited on approved exit requests.' });
      return;
    }

    res.json({ success: true, data: { id, clearanceChecklist } });
  } catch (error) {
    next(error);
  }
});

const workflowSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('START_SETTLEMENT') }).strict(),
  z.object({ action: z.literal('RECORD_SETTLEMENT'), settlement: settlementSchema }).strict(),
  z.object({ action: z.literal('COMPLETE_EXIT') }).strict(),
]);

type WorkflowAction = z.infer<typeof workflowSchema>;
type WorkflowFields = {
  status: string;
  clearanceChecklist?: unknown;
  finalSettlement?: unknown;
};

function workflowError(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

function applyWorkflow(request: WorkflowFields | undefined, input: WorkflowAction) {
  if (!request) return workflowError(404, 'Exit request not found.');

  const finalSettlement = readSettlement(request.finalSettlement);
  const current = { status: request.status, finalSettlement };

  if (input.action === 'START_SETTLEMENT') {
    if (request.status === 'PENDING_SETTLEMENT') return current;
    if (request.status !== 'APPROVED') {
      return workflowError(409, 'Only approved exit requests can move to final settlement.');
    }
    const completed = readChecklist(request.clearanceChecklist);
    if (!clearanceItem.options.every(item => completed.includes(item))) {
      return workflowError(409, 'Save all clearance items before starting final settlement.');
    }
    return { ...current, status: 'PENDING_SETTLEMENT' };
  }

  if (input.action === 'COMPLETE_EXIT' && request.status === 'COMPLETED') return current;
  if (request.status !== 'PENDING_SETTLEMENT') {
    return workflowError(409, 'This exit request is no longer in final settlement.');
  }

  if (input.action === 'RECORD_SETTLEMENT') {
    const { amount, paidOn, reference } = input.settlement;
    const settlement = { amount: Number(amount).toFixed(2), paidOn, reference };
    if (Number(amount) > 0 && !reference) {
      return workflowError(400, 'Enter the payment reference.');
    }
    return { ...current, finalSettlement: settlement };
  }

  if (!finalSettlement) {
    return workflowError(409, 'Record the final settlement before completing the exit.');
  }
  return { ...current, status: 'COMPLETED' };
}

router.patch('/requests/:id/workflow', validate(workflowSchema), async (req, res, next) => {
  const requestId = z.uuid().safeParse(req.params.id);
  if (!requestId.success) {
    res.status(400).json({ success: false, message: 'Invalid exit request ID.' });
    return;
  }

  const id = requestId.data;
  const input = req.body as WorkflowAction;

  try {
    let saved;
    if (process.env.DATABASE_PROVIDER === 'dynamodb') {
      saved = await repository().transaction(async tx => {
        const request = await tx.get<WorkflowFields>('offboarding_exit_requests', { id });
        const changes = applyWorkflow(request, input);
        if (request) await tx.replace('offboarding_exit_requests', { ...request, id, ...changes });
        return changes;
      });
    } else {
      const connection = await db.getConnection();
      try {
        await connection.beginTransaction();
        const [rows] = await connection.execute<(RowDataPacket & WorkflowFields)[]>(
          'SELECT status, clearanceChecklist, finalSettlement FROM offboarding_exit_requests WHERE id = ? FOR UPDATE',
          [id],
        );
        saved = applyWorkflow(rows[0], input);
        await connection.execute(
          'UPDATE offboarding_exit_requests SET status = ?, finalSettlement = ? WHERE id = ?',
          [saved.status, saved.finalSettlement ? JSON.stringify(saved.finalSettlement) : null, id],
        );
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    }

    res.json({ success: true, data: { id, ...saved } });
  } catch (error) {
    next(error);
  }
});

export default router;