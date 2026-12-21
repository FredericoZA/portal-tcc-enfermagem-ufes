export interface PublicationChoice {
  publicationNotBefore?:string;
  publishFullWork: boolean;
  publishExpandedAbstract: boolean;
}
export interface PublicFiles {
  fullWork: boolean;
  expandedAbstract: boolean;
}
export interface PublicationChoiceRequest extends PublicationChoice {
  previouslyPublic?: PublicFiles;
  id: string;
  requestedBy: string;
  requestedAt: string;
  revision: number;
  status: 'REVOKING_DRIVE' | 'EDITING' | 'AWAITING_SIGNATURE' | 'COMPLETED';
  previousTermJobIds: string[];
  revokeFileIds: string[];
  previousTermFileIds?: string[];
  previousTermsDestroyedAt?: string;
  signatureJobId?: string;
  termModelFailure?: { version:number; at:string; studioRevision:number; attemptedAt?:string };
  signedTermFileId?: string;
  completedAt?: string;
  lastError?: string;
}
export interface PublicationChoiceView extends PublicationChoice {
  previouslyPublic?: PublicFiles;
  availableFullWork: boolean;
  availableExpandedAbstract: boolean;
  revision: number;
  request?: Pick<PublicationChoiceRequest, 'id' | 'status' | 'requestedAt' | 'completedAt' | 'lastError'> & {
    canRetry: boolean;
  };
}
