import { api, type ApiResponse } from './client';

export interface CreateExitRequestInput {
  requestId: string;
  employeeId: string;
  lastWorkingDay: string;
  reason: string;
}

export interface SavedExitRequest {
  id: string;
  status: string;
}

export const clearanceItems = [
  { id: 'EQUIPMENT_RETURNED', department: 'IT', label: 'Return laptop, charger and assigned equipment' },
  { id: 'ACCESS_REMOVAL_SCHEDULED', department: 'IT', label: 'Confirm the access removal schedule' },
  { id: 'ID_AND_KEYS_RETURNED', department: 'Admin', label: 'Return ID card and keys' },
  { id: 'FINANCE_REVIEWED', department: 'Finance', label: 'Review loans and salary advances' },
  { id: 'HR_DOCUMENTS_VERIFIED', department: 'HR', label: 'Verify employee documents' },
] as const;

export type ClearanceItem = typeof clearanceItems[number]['id'];

export interface FinalSettlement {
  amount: string;
  paidOn: string;
  reference: string;
}

export type ExitWorkflowAction =
  | { action: 'START_SETTLEMENT' }
  | { action: 'RECORD_SETTLEMENT'; settlement: FinalSettlement }
  | { action: 'COMPLETE_EXIT' };

export interface ExitRequest extends SavedExitRequest {
  employeeId: string;
  employeeName: string;
  employeeNo: string | null;
  lastWorkingDay: string;
  reason: string;
  clearanceChecklist: ClearanceItem[];
  finalSettlement: FinalSettlement | null;
}

export async function listExitRequests(signal: AbortSignal) {
  const response = await api.get<ApiResponse<ExitRequest[]>>(
    '/api/offboarding/requests',
    { signal },
  );
  return response.data.data;
}

export type ExitRequestDecision = 'APPROVED' | 'REJECTED';

export async function decideExitRequest(id: string, status: ExitRequestDecision) {
  const response = await api.patch<ApiResponse<SavedExitRequest>>(
    `/api/offboarding/requests/${encodeURIComponent(id)}/decision`,
    { status },
  );
  return response.data.data;
}

export async function saveExitClearance(id: string, clearanceChecklist: ClearanceItem[]) {
  const response = await api.patch<ApiResponse<Pick<ExitRequest, 'id' | 'clearanceChecklist'>>>(
    `/api/offboarding/requests/${encodeURIComponent(id)}/clearance`,
    { clearanceChecklist },
  );
  return response.data.data;
}

export async function updateExitWorkflow(id: string, input: ExitWorkflowAction) {
  const response = await api.patch<ApiResponse<Pick<ExitRequest, 'id' | 'status' | 'finalSettlement'>>>(
    `/api/offboarding/requests/${encodeURIComponent(id)}/workflow`,
    input,
  );
  return response.data.data;
}

export async function createExitRequest(input: CreateExitRequestInput) {
  const response = await api.post<ApiResponse<SavedExitRequest>>(
    '/api/offboarding/requests',
    input,
  );
  return response.data.data;
}