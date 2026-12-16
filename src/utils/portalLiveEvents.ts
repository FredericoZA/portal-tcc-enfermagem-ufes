/** Contrato de eventos de atualização remota entre módulos independentes. */
export const PORTAL_LIVE_UPDATE_EVENT = 'portal:remote-data-changed';
export const PORTAL_REPOSITORY_CHANGED_EVENT = 'portal:repository-changed';
export const PORTAL_LIVE_POLL_INTERVAL_MS = 30_000;
export const PORTAL_PUBLIC_POLL_INTERVAL_MS = 60_000;
export type PortalLiveUpdate = { revision:string };

// Only the opaque, public revision is shared. Never cache process data here.
let lastSyncAt=0;
export function noteSuccessfulSync(now=Date.now()){lastSyncAt=now;}

export function reservationRefreshDue(lastRead:number, now=Date.now()){
  // A missed event or a failed sync must not leave a pending reservation stuck.
  return !lastSyncAt || now<lastSyncAt || now-lastSyncAt>45_000 || now-lastRead>=300_000;
}
