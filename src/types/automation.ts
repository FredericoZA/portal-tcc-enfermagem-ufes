import type {EmailRecipientRole} from './integrationStudio';
import type { DocumentType, ProcessData, ProcessRole } from './index';
import type { SignatureJob, SignatureJobStatus } from './signatures';

export type WorkflowEventCode =
  | 'TCC_CREATED'
  | 'LOCATION_CONFIRMED'
  | 'INVITATION_SENT'
  | 'EVALUATION_SUBMITTED'
  | 'REPOSITORY_SUBMITTED'
  | 'SIGNATURE_REQUESTED'
  | 'SIGNATURE_COMPLETED'
  | 'PROCESS_COMPLETED'
  | (string & {});

export type WorkflowActionKind = 'DOCUMENT' | 'EMAIL' | 'FORM' | 'SYSTEM_ACTION' | 'NATIVE_ACTIVITY';

export interface ExecutableWorkflowAction {
  id: string;
  kind: WorkflowActionKind;
  referenceId?: string;
  title: string;
  detail?: string;
  executionEvent?: WorkflowEventCode;
  condition?: import('./integrationStudio').StudioCondition;
}

export interface ExecutableWorkflowStage {
  id: string;
  order: number;
  title: string;
  eventCode: WorkflowEventCode;
  description?: string;
  actions: ExecutableWorkflowAction[];
}

export interface WorkflowValidationIssue {
  code:
    | 'DUPLICATE_STAGE'
    | 'DUPLICATE_ACTION'
    | 'MISSING_TRIGGER'
    | 'MISSING_REFERENCE'
    | 'UNKNOWN_REFERENCE'
    | 'INVALID_TEMPLATE'
    | 'INVALID_CONDITION'
    | 'INVALID_FORM_RULE'
    | 'MISSING_EXTERNAL_TEMPLATE'
    | 'INACCESSIBLE_APPEARANCE';
  path: string;
  message: string;
  severity: 'ERROR' | 'WARNING';
}

export interface WorkflowPlanAction extends ExecutableWorkflowAction {
  stageId: string;
  idempotencyKey: string;
}

export interface WorkflowPlan {
  eventCode: WorkflowEventCode;
  processId: string;
  protocol: string;
  variables: Record<string, string>;
  actions: WorkflowPlanAction[];
  issues: WorkflowValidationIssue[];
}

export type WorkflowActionStatus = 'COMPLETED' | 'SKIPPED' | 'FAILED';

export interface WorkflowActionExecution {
  documentModelErrorCode?: import('../utils/documentModelErrors').DocumentModelError['code'];
  /** Participant roles captured when a form task is released; never an authorization grant. */
  formRecipientRoles?: EmailRecipientRole[];
  startedAt?: string;
  completedAt?: string;
  actionId: string;
  stageId: string;
  kind: WorkflowActionKind;
  /** Server-recorded identity of this exact action, retained across recovery. */
  idempotencyKey?: string;
  status: WorkflowActionStatus;
  externalId?: string;
  error?: string;
}

export interface WorkflowSimulationScenario {
  publication?: boolean;
  secondAuthor?: boolean;
  thirdAuthor?: boolean;
  locationOutcome?: 'CONFIRMED' | 'PENDING' | 'UNAVAILABLE';
  locationConfirmed?: boolean;
  failActionId?: string;
  ataSignaturePending?: boolean;
}

export interface WorkflowSimulationResult {
  simulated: true;
  externalEffects: false;
  events: Array<{ event: string; role: string; state: string; details?: WorkflowActionExecution[]; issues?: WorkflowValidationIssue[] }>;
  emails: Array<{ to: string[]; subject: string; text: string; html?: string; attachments: string[] }>;
  note: string;
}

export type WorkflowTraceEntry = Pick<WorkflowRun, 'id' | 'protocol' | 'eventCode' | 'startedAt' | 'completedAt' | 'status' | 'studioRevision'> & { failedActions: number };

export interface WorkflowRun {
  studioRevision?: number;
  sourceDataRevision?: number;
  id: string;
  processId: string;
  protocol: string;
  eventCode: WorkflowEventCode;
  actorEmail: string;
  startedAt: string;
  completedAt: string;
  status: 'COMPLETED' | 'PARTIAL_FAILURE' | 'FAILED_VALIDATION';
  actions: WorkflowActionExecution[];
  issues: WorkflowValidationIssue[];
  /** Valores fornecidos pelo evento (por exemplo, respostas do formulário)
   * necessários para uma repetição idempotente da mesma execução. */
  eventVariables?: Record<string, string>;
}

export type EmailDeliveryStatus = 'ACCEPTED_BY_GMAIL' | 'FAILED' | 'RETRY';

export interface EmailDeliveryAttempt {
  number: number;
  startedAt: string;
  completedAt: string;
  status: EmailDeliveryStatus;
  gmailMessageId?: string;
  gmailThreadId?: string;
  /** Conta autenticada retornada pelo provedor ao aceitar esta tentativa. */
  sender?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface EmailDeliveryRecord {
  /** Metadata only; original bytes remain in their document storage. */
  attachmentManifest?: Array<{fileName:string;mimeType:string;sha256:string;byteLength:number}>;
  communicationCopy?: {sourceDeliveryId:string;sourceTemplateId?:string;operationId:string;reason:string;confirmedBy:string;confirmedAt:string};
  sourceDataRevision?: number;
  rfcMessageId?:string;
  replyThreadId?:string;
  replyMessageId?:string;
  id: string;
  processId?: string;
  protocol?: string;
  workflowRunId?: string;
  studioRevision?: number;
  /** Evento e respostas mínimas necessários para reconstruir uma tentativa
   * sem depender de um WorkflowRun que pode ter falhado antes de registrar o
   * identificador externo da entrega. */
  workflowEventCode?: WorkflowEventCode;
  workflowEventVariables?: Record<string, string>;
  templateId?: string;
  idempotencyKey: string;
  recipient: string;
  additionalRecipients?: string[];
  cc?: string[];
  workflowCc?: string[];
  auditCopyMode?: 'operational' | 'sensitive';
  auditCopyEmail?: string;
  requestedBy?: string;
  sender?: string;
  subject: string;
  /** Conteúdo efetivamente enviado à última tentativa, inclusive se ela falhar. */
  renderedText?: string;
  renderedHtml?: string;
  status: EmailDeliveryStatus;
  attempts: EmailDeliveryAttempt[];
  maxAttempts: number;
  nextRetryAt?: string;
  acceptedAt?: string;
  dispatchState?: 'SENDING' | 'UNCERTAIN';
  dispatchStartedAt?: string;
  dispatchLeaseUntil?: string;
  createdAt: string;
  updatedAt: string;
}

export type AstenEventStatus =
  | 'CREATED'
  | 'SENT'
  | 'PARTIALLY_SIGNED'
  | 'SIGNED'
  | 'DECLINED'
  | 'CANCELED'
  | 'EXPIRED'
  | 'ERROR'
  | 'UNMATCHED';

export interface AstenWebhookEvent {
  id: string;
  fingerprint: string;
  envelopeId?: string;
  status: AstenEventStatus;
  receivedAt: string;
  duplicate: boolean;
  matchedJobId?: string;
  safePayload: Record<string, unknown>;
  processedAt?: string;
  processingLeaseUntil?: string;
  retryAfter?: string;
  attempts?: number;
  lastError?: string;
}

export interface AstenEnvelopeTimeline {
  envelopeId: string;
  jobId?: string;
  status: AstenEventStatus;
  firstSeenAt: string;
  lastSeenAt: string;
  eventIds: string[];
}

export interface AstenOperationalDashboard {
  generatedAt: string;
  totalJobs: number;
  jobsByStatus: Partial<Record<SignatureJobStatus, number>>;
  envelopes: AstenEnvelopeTimeline[];
  unmatchedEvents: AstenWebhookEvent[];
  duplicateEvents: number;
  needsAttention: Array<{
    jobId: string;
    processId: string;
    protocol: string;
    documentType: Exclude<DocumentType, 'CONVITE'>;
    status: SignatureJobStatus;
    reason: string;
  }>;
  recentEvents: AstenWebhookEvent[];
}

export interface CanonicalSignatureRecipient {
  role: 'STUDENT' | 'ADVISOR' | 'EXAMINER' | 'CO_ADVISOR' | 'PRESIDENT';
  name: string;
  email: string;
  order: 1;
}

export interface CanonicalSignaturePlan {
  documentType: Exclude<DocumentType, 'CONVITE'>;
  required: boolean;
  reason?: string;
  signers: CanonicalSignatureRecipient[];
}

export interface WorkflowRuntimeContext {
  /** Completed effects preserved during a reviewed recovery of this event. */
  completedActions?: WorkflowActionExecution[];
  /** Server enables this only for the same stored process and studio revisions. */
  preserveActionIdentity?: boolean;
  process: ProcessData;
  actorEmail: string;
  actorRoles: ProcessRole[];
  eventCode: WorkflowEventCode;
  occurredAt?: string;
  extraVariables?: Record<string, unknown>;
}

export type AstenDashboardJob = Pick<
  SignatureJob,
  'id' | 'processId' | 'protocol' | 'documentType' | 'status' | 'providerEnvelopeId' | 'updatedAt' | 'lastError'
>;
