import { useState } from 'react';
import { clearanceItems, saveExitClearance, updateExitWorkflow, type ClearanceItem, type ExitRequest, type ExitWorkflowAction } from '../../../lib/api/offboarding';

export default function ExitWorkflow({ request, busy, onSave }: {
  request: ExitRequest;
  busy: boolean;
  onSave: (save: () => Promise<Partial<ExitRequest>>) => Promise<void>;
}) {
  const { id, status, clearanceChecklist, finalSettlement } = request;
  const [checkedItems, setCheckedItems] = useState<ClearanceItem[]>(clearanceChecklist);
  const allCleared = clearanceItems.every(item => clearanceChecklist.includes(item.id));
  const checklistChanged = clearanceItems.some(item =>
    checkedItems.includes(item.id) !== clearanceChecklist.includes(item.id),
  );

  if (status === 'PENDING_APPROVAL' || status === 'REJECTED') return null;

  return (
    <div className="mt-4 space-y-4 border-t border-slate-200 pt-4">
      <form onSubmit={event => {
        event.preventDefault();
        void onSave(() => saveExitClearance(id, checkedItems));
      }}>
        <fieldset disabled={busy || status !== 'APPROVED'} className="space-y-2">
          <legend className="font-semibold text-slate-900">Clearance</legend>
          {clearanceItems.map(item => (
            <label key={item.id} className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={checkedItems.includes(item.id)}
                onChange={event => {
                  const checked = event.currentTarget.checked;
                  setCheckedItems(items => checked
                    ? [...items, item.id]
                    : items.filter(id => id !== item.id));
                }}
                className="mt-1"
              />
              <span>{item.department} · {item.label}</span>
            </label>
          ))}
          {status === 'APPROVED' && (
            <button type="submit" className="btn-primary app-action-compact" disabled={!checklistChanged}>
              Save Clearance
            </button>
          )}
        </fieldset>
      </form>

      {status === 'APPROVED' && (
        <button type="button" className="btn-secondary app-action-compact" disabled={busy || !allCleared || checklistChanged}
          onClick={() => void onSave(() => updateExitWorkflow(id, { action: 'START_SETTLEMENT' }))}>
          Start Final Settlement
        </button>
      )}

      {status === 'PENDING_SETTLEMENT' && (
        <form onSubmit={event => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const input: ExitWorkflowAction = {
            action: 'RECORD_SETTLEMENT',
            settlement: {
              amount: String(fields.get('amount') ?? ''),
              paidOn: String(fields.get('paidOn') ?? ''),
              reference: String(fields.get('reference') ?? ''),
            },
          };
          void onSave(() => updateExitWorkflow(id, input));
        }}>
          <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-3">
            <legend className="mb-2 font-semibold text-slate-900">Final Settlement</legend>
            <label>Amount (LKR)
              <input type="number" name="amount" min="0" max="9999999999.99" step="0.01"
                required defaultValue={finalSettlement?.amount} className="input-field w-full" />
            </label>
            <label>Settlement date
              <input type="date" name="paidOn" required defaultValue={finalSettlement?.paidOn}
                className="input-field w-full" />
            </label>
            <label>Payment reference
              <input name="reference" maxLength={120} defaultValue={finalSettlement?.reference}
                className="input-field w-full" />
            </label>
            <button type="submit" className="btn-primary app-action-compact">Save Settlement</button>
          </fieldset>
        </form>
      )}

      {finalSettlement && (
        <p role="status" className="break-words text-slate-700">
          Recorded settlement: LKR {finalSettlement.amount} · {finalSettlement.paidOn}
          {finalSettlement.reference && ` · ${finalSettlement.reference}`}
        </p>
      )}

      {status === 'PENDING_SETTLEMENT' && finalSettlement && (
        <button type="button" className="btn-primary app-action-compact" disabled={busy}
          onClick={() => void onSave(() => updateExitWorkflow(id, { action: 'COMPLETE_EXIT' }))}>
          Complete Exit
        </button>
      )}
    </div>
  );
}
