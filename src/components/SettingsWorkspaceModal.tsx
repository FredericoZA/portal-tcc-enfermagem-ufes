import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

export interface SettingsWorkspaceSection {
  id: string;
  label: string;
  description?: string;
  icon?: React.ComponentType<{ className?: string }>;
  content: React.ReactNode;
  /** Superfícies operacionais podem ocupar integralmente o workspace. */
  fullBleed?: boolean;
}

interface SettingsWorkspaceModalProps {
  open: boolean;
  title: string;
  icon?: React.ComponentType<{ className?: string }>;
  sections: SettingsWorkspaceSection[];
  onClose: () => void;
}

type EmbeddedCapableProps = { embedded?: boolean };

const SettingsWorkspaceHeaderHostContext = createContext<HTMLDivElement | null>(null);
const SettingsWorkspaceLeadingHostContext = createContext<HTMLDivElement | null>(null);
export const SettingsWorkspaceLeadingPortal: React.FC<{children:React.ReactNode}> = ({children}) => {
  const host=useContext(SettingsWorkspaceLeadingHostContext);
  return host?createPortal(children,host):null;
};

export const SettingsWorkspaceHeaderPortal: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const host = useContext(SettingsWorkspaceHeaderHostContext);
  return host ? createPortal(children, host) : null;
};

/** Mantém o ícone e a seleção no mesmo controle, inclusive em cabeçalhos estreitos. */
export const SettingsWorkspaceSelector: React.FC<{
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  'aria-label': string;
  title?: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}> = ({ icon: Icon, 'aria-label': label, title, value, onChange, children }) => (
  <label className="portal-settings-header-selector">
    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
    <select aria-label={label} title={title} value={value} onChange={event => onChange(event.target.value)}>
      {children}
    </select>
  </label>
);

const SHEET_SECTION_IDS = new Set(['defense-locations', 'authorizations', 'signature-ledger', 'audit-ledger', 'feedback-ledger']);

export const SettingsWorkspaceModal: React.FC<SettingsWorkspaceModalProps> = ({ open, title, icon: TitleIcon, sections, onClose }) => {
  const firstId = sections[0]?.id || '';
  const [activeId, setActiveId] = useState(firstId);
  const [headerHost, setHeaderHost] = useState<HTMLDivElement | null>(null);
  const [leadingHost,setLeadingHost]=useState<HTMLDivElement|null>(null);

  useEffect(() => {
    if (open && (!activeId || !sections.some((section) => section.id === activeId))) setActiveId(firstId);
  }, [open, activeId, firstId, sections]);

  useEffect(() => {
    if (!open) setHeaderHost(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const nestedLayerOpen = document.getElementsByClassName('portal-search-popover').length > 0
        || document.getElementsByClassName('portal-table-settings-popover').length > 0
        || document.getElementsByClassName('portal-core-column-popup').length > 0
        || Boolean(document.querySelector('dialog[open], [data-portal-preview-dialog="true"]'));
      if (!nestedLayerOpen) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const current = useMemo(() => sections.find((section) => section.id === activeId) || sections[0], [sections, activeId]);
  if (!open || !current) return null;

  const singlePane = sections.length === 1;
  const sheetWorkspace = singlePane && SHEET_SECTION_IDS.has(current.id);
  const workflowWorkspace = singlePane && current.id === 'workflow';
  const compactWorkspace = singlePane && ['identity', 'integrations'].includes(current.id);
  const fullBleed = current.fullBleed ?? (current.id === 'integrations' || current.id === 'models-documents' || sheetWorkspace);
  // Um elemento HTML nativo não aceita o atributo booleano "embedded".
  const canEmbedComponent = singlePane && React.isValidElement(current.content) && typeof current.content.type !== 'string' && current.content.type !== React.Fragment;
  const singlePaneContent = canEmbedComponent
    ? React.cloneElement(current.content as React.ReactElement<EmbeddedCapableProps>, { embedded: true })
    : current.content;

  const workspaceContent = singlePane ? (
    <main
      className={`portal-settings-single-pane min-h-0 min-w-0 flex-1 p-0 ${sheetWorkspace ? 'flex flex-col overflow-hidden' : workflowWorkspace ? 'overflow-y-auto overflow-x-hidden' : 'overflow-auto'}`}
      data-portal-full-bleed={fullBleed ? 'true' : 'false'}
      data-portal-sheet-workspace={sheetWorkspace ? 'true' : 'false'}
      data-portal-workflow-workspace={workflowWorkspace ? 'true' : 'false'}
      style={{ backgroundColor: 'var(--portal-surface-page)' }}
    >
      {singlePaneContent}
    </main>
  ) : (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row" style={{ backgroundColor: 'var(--portal-surface-page)' }}>
      <aside className="max-h-44 w-full shrink-0 overflow-y-auto border-b border-slate-300 p-2 md:max-h-none md:w-56 md:border-b-0 md:border-r" style={{ backgroundColor: 'var(--portal-surface-card)' }}>
        <div className="space-y-1">{sections.map((section) => {
            const Icon = section.icon;
            const selected = section.id === current.id;
            return <button
              key={section.id}
              type="button"
              onClick={() => setActiveId(section.id)}
              className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors ${selected ? 'text-white' : 'border-transparent text-slate-800 hover:border-slate-300'}`}
              style={selected
                ? { backgroundColor: 'var(--portal-brand-action)', borderColor: 'var(--portal-brand-action-border)' }
                : { backgroundColor: 'var(--portal-surface-inner)' }}
            >
              {Icon && <Icon className="mt-0.5 h-4 w-4 shrink-0"/>}
              <span className="min-w-0"><strong className="block text-[11px] font-black normal-case">{section.label}</strong>{section.description && <span className={`mt-0.5 block text-[9px] leading-4 ${selected ? 'text-white/80' : 'text-slate-500'}`}>{section.description}</span>}</span>
            </button>;
          })}
        </div>
      </aside>
      <main
        className={`portal-settings-workspace-main min-w-0 flex-1 overflow-y-auto ${fullBleed ? 'p-0' : 'p-3 sm:p-4'}`}
        data-portal-full-bleed={fullBleed ? 'true' : 'false'}
        style={{ backgroundColor: 'var(--portal-surface-page)' }}
      >
        <div
          className={`portal-settings-workspace-content min-w-0 ${fullBleed ? 'min-h-full h-full rounded-none' : 'rounded-xl'}`}
          data-portal-full-bleed={fullBleed ? 'true' : 'false'}
          style={{ backgroundColor: 'var(--portal-surface-card)' }}
        >
          {current.content}
        </div>
      </main>
    </div>
  );

  return <div className={`portal-modal-backdrop fixed inset-0 z-[1000005] flex items-center justify-center ${sheetWorkspace ? 'portal-settings-sheet-backdrop' : 'p-2 sm:p-4'}`} onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}>
    <section
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-portal-sheet-workspace={sheetWorkspace ? 'true' : 'false'}
      data-portal-workflow-workspace={workflowWorkspace ? 'true' : 'false'}
      data-portal-full-bleed={fullBleed ? 'true' : 'false'}
      data-portal-form-workspace={singlePane && current.id === 'forms' ? 'true' : 'false'}
      data-portal-email-workspace={singlePane && current.id === 'emails' ? 'true' : 'false'}
      data-portal-compact={compactWorkspace ? 'true' : 'false'}
      className="portal-settings-workspace flex flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--portal-surface-page)' }}
    >
      <header className="portal-settings-workspace-header">
        <div className="portal-settings-workspace-title min-w-0">
          {TitleIcon && <TitleIcon className="h-4 w-4 shrink-0" aria-hidden="true"/>}
          <h2 className="truncate">{title}</h2>
          <div ref={setLeadingHost} className="flex items-center gap-2"/>
        </div>
        <div className="portal-settings-workspace-actions">
          <div ref={setHeaderHost} className="flex min-w-0 flex-wrap items-center justify-end gap-1.5" data-settings-workspace-header-actions="true" />
        </div>
      </header>
      <div className="portal-settings-workspace-divider" aria-hidden="true" />

      <SettingsWorkspaceLeadingHostContext.Provider value={leadingHost}>
      <SettingsWorkspaceHeaderHostContext.Provider value={headerHost}>
        {workspaceContent}
      </SettingsWorkspaceHeaderHostContext.Provider>
      </SettingsWorkspaceLeadingHostContext.Provider>
    </section>
  </div>;
};
