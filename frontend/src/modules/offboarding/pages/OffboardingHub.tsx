import { useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import {
  createExitRequest,
  decideExitRequest,
  listExitRequests,
  type ExitRequest,
  type ExitRequestDecision,
  type SavedExitRequest,
} from '../../../lib/api/offboarding';
import ExitWorkflow from '../components/ExitWorkflow';
import WorkspaceScrollArea from '../../../components/WorkspaceScrollArea';
import EmployeeLookup from '../../employee_information/components/EmployeeLookup';
import type { MemberData } from '../../../lib/api/users';

const summaryCards = [
  { label: 'Active offboardings', statuses: ['PENDING_APPROVAL', 'APPROVED', 'PENDING_SETTLEMENT'] },
  { label: 'Awaiting approval', statuses: ['PENDING_APPROVAL'] },
  { label: 'Pending settlements', statuses: ['PENDING_SETTLEMENT'] },
  { label: 'Completed exits', statuses: ['COMPLETED'] },
];

export default function OffboardingHub() {
  const [selectedEmployee, setSelectedEmployee] = useState<MemberData | null>(null);
  const [requestPreview, setRequestPreview] = useState<{
    requestId: string;
    employeeId: string;
    employeeName: string;
    lastWorkingDay: string;
    reason: string;
  } | null>(null);
  const [savedRequest, setSavedRequest] = useState<SavedExitRequest | null>(null);
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [exitRequests, setExitRequests] = useState<ExitRequest[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [listRevision, setListRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setListLoading(true);
    setListError('');

    listExitRequests(controller.signal)
      .then(requests => {
        if (!controller.signal.aborted) setExitRequests(requests);
      })
      .catch(() => {
        if (!controller.signal.aborted) setListError('Unable to load exit requests.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setListLoading(false);
      });

    return () => controller.abort();
  }, [listRevision]);

  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState('');

  async function saveRequestChange(id: string, save: () => Promise<Partial<ExitRequest>>) {
    if (decidingId || listLoading || listError || saving) return;

    setDecidingId(id);
    setDecisionError('');

    try {
      const saved = await save();
      setExitRequests(requests => requests.map(request =>
        request.id === id ? { ...request, ...saved } : request,
      ));
    } catch (error) {
      const response = isAxiosError<{ message?: string }>(error) ? error.response : undefined;
      setDecisionError(response?.data?.message || 'Unable to update this request. Try again.');
      if (response?.status === 404 || response?.status === 409) {
        setListRevision(revision => revision + 1);
      }
    } finally {
      setDecidingId(null);
    }
  }

  function handleDecision(id: string, status: ExitRequestDecision) {
    return saveRequestChange(id, () => decideExitRequest(id, status));
  }

  async function submitExitRequest() {
    if (!requestPreview || saving || decidingId) return;

    const { requestId, employeeId, lastWorkingDay, reason } = requestPreview;
    setSaveError('');
    if (!reason || reason.length > 2000) {
      setSaveError('Enter a reason between 1 and 2,000 characters, then preview it again.');
      return;
    }

    setSaving(true);
    try {
      const saved = await createExitRequest({ requestId, employeeId, lastWorkingDay, reason });
      setSavedRequest(saved);
      setListRevision(revision => revision + 1);
      setRequestPreview(null);
      setSelectedEmployee(null);
      formRef.current?.reset();
    } catch (error) {
      const message = isAxiosError<{ message?: string }>(error)
        ? error.response?.data?.message
        : undefined;
      setSaveError(message || 'Unable to save the exit request. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="workspace-frame">
      <WorkspaceScrollArea label="Offboarding workspace">
        <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-8">
          <header>
            <h1 className="text-2xl font-bold text-slate-900">Offboarding</h1>
            <p className="mt-1 text-sm text-slate-600">
              Manage exit requests, clearance and final settlements.
            </p>
          </header>

          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {summaryCards.map(({ label, statuses }) => {
              const count = exitRequests.filter(request => statuses.includes(request.status)).length;

              return (
                <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
                  <dt className="text-sm font-medium text-slate-600">{label}</dt>
                  <dd className="mt-2 text-2xl font-bold text-slate-900">
                    {listLoading || listError ? '—' : count}
                  </dd>
                </div>
              );
            })}
          </dl>

          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
            <h2 className="text-lg font-bold text-slate-900">Employee exits</h2>

            <details className="mt-3">
              <summary className="btn-primary inline-flex w-fit cursor-pointer list-none">
                Create Exit Request
              </summary>

              <form
                ref={formRef}
                inert={saving}
                className="mt-4 grid gap-4 sm:grid-cols-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  setSaveError('');
                  setSavedRequest(null);
                  if (!selectedEmployee?.employee?.id) return;

                  const fields = new FormData(event.currentTarget);
                  const employeeId = selectedEmployee.employee.id;
                  const lastWorkingDay = String(fields.get('lastWorkingDay') ?? '');
                  const reason = String(fields.get('reason') ?? '').trim();
                  const sameRequest = requestPreview?.employeeId === employeeId &&
                    requestPreview.lastWorkingDay === lastWorkingDay &&
                    requestPreview.reason === reason;

                  setRequestPreview({
                    requestId: sameRequest ? requestPreview.requestId : crypto.randomUUID(),
                    employeeId,
                    employeeName: selectedEmployee.name || selectedEmployee.email,
                    lastWorkingDay,
                    reason,
                  });
                }}
              >
                <div className="space-y-1">
                  <p className="text-sm font-medium text-slate-700">Employee</p>
                  <EmployeeLookup onSelect={setSelectedEmployee} />
                  {selectedEmployee && (
                    selectedEmployee.employee?.id ? (
                      <p className="break-words text-sm text-slate-700" role="status">
                        Selected: {selectedEmployee.name || selectedEmployee.email}
                        {selectedEmployee.employee.employeeNo && ` · ${selectedEmployee.employee.employeeNo}`}
                      </p>
                    ) : (
                      <p className="text-sm text-red-700" role="alert">
                        This account has no employee profile. Select an employee.
                      </p>
                    )
                  )}
                </div>

                <label className="block text-[13px] font-semibold text-slate-700">
                  Last Working Day
                  <input
                    type="date"
                    name="lastWorkingDay"
                    className="input-field mt-1 w-full"
                    required
                  />
                </label>

                <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
                  Reason for Leaving
                  <textarea
                    name="reason"
                    className="input-field mt-1 w-full"
                    rows={3}
                    required
                  />
                </label>

                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={!selectedEmployee?.employee?.id}
                  >
                    Preview Exit Request
                  </button>
                </div>
              </form>
            </details>

            {saveError && (
              <p className="mt-3 text-sm text-red-700" role="alert">{saveError}</p>
            )}

            {savedRequest && (
              <p className="mt-3 text-sm text-emerald-700" role="status">
                Exit request saved. Status: {savedRequest.status.replace(/_/g, ' ').toLowerCase()}.
              </p>
            )}

            {requestPreview && (
              <div className="mt-4 rounded-lg bg-slate-50 p-4 text-sm">
                <h3 className="font-semibold text-slate-900">Exit Request Preview</h3>
                <p className="mt-2">Employee: {requestPreview.employeeName}</p>
                <p>Last Working Day: {requestPreview.lastWorkingDay}</p>
                <p className="whitespace-pre-wrap break-words">Reason: {requestPreview.reason}</p>
                <button
                  type="button"
                  className="btn-primary mt-4"
                  onClick={() => void submitExitRequest()}
                  disabled={saving || decidingId !== null}
                >
                  {saving ? 'Saving…' : 'Submit Exit Request'}
                </button>
              </div>
            )}
            <div className="mt-5 border-t border-slate-200 pt-4">
              {listLoading && <p role="status">Loading exit requests…</p>}

              {listError && (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-sm text-red-700" role="alert">{listError}</p>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => setListRevision(revision => revision + 1)}
                  >
                    Retry
                  </button>
                </div>
              )}

              {!listLoading && !listError && exitRequests.length === 0 && (
                <p className="text-sm text-slate-600">No exit requests yet.</p>
              )}

              {decisionError && <p className="mb-3 text-sm text-red-700" role="alert">{decisionError}</p>}

              <ul className="space-y-2">
                {exitRequests.map(request => (
                  <li key={request.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                    <p className="font-semibold text-slate-900">
                      {request.employeeName}
                      {request.employeeNo && ` · ${request.employeeNo}`}
                    </p>
                    <p>Last working day: {request.lastWorkingDay}</p>
                    <p className="whitespace-pre-wrap break-words">Reason: {request.reason}</p>
                    <p className="capitalize">
                      Status: {request.status.replace(/_/g, ' ').toLowerCase()}
                    </p>

                    {request.status === 'PENDING_APPROVAL' && (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          className="btn-primary app-action-compact"
                          onClick={() => void handleDecision(request.id, 'APPROVED')}
                          disabled={decidingId !== null || saving || listLoading || Boolean(listError)}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="btn-secondary app-action-compact"
                          onClick={() => void handleDecision(request.id, 'REJECTED')}
                          disabled={decidingId !== null || saving || listLoading || Boolean(listError)}
                        >
                          Reject
                        </button>
                      </div>
                    )}
                    <ExitWorkflow
                      key={JSON.stringify([request.status, request.clearanceChecklist, request.finalSettlement])}
                      request={request}
                      busy={decidingId !== null || saving || listLoading || Boolean(listError)}
                      onSave={save => saveRequestChange(request.id, save)}
                    />
                    {decidingId === request.id && <p className="mt-2" role="status">Saving…</p>}
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </div>
      </WorkspaceScrollArea>
    </div>
  );
}