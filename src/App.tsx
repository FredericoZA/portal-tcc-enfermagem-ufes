import {PortalOperationStatus} from './components/PortalOperationStatus';
import {ProcessDeepLink} from './components/ProcessDeepLink';
import {setProcessLink} from './utils/processLink';
import {registerModalEscape} from './utils/modalEscape';
import { PortalDialogs } from './components/PortalDialogs';
import { PortalErrorBoundary } from './components/PortalErrorBoundary';
import { PortalModalShell } from './components/PortalModalShell';
import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {GraduationCap} from 'lucide-react';
import { AuthProvider } from './context/AuthContext';
import { PortalLiveSync } from './components/PortalLiveSync';
import { UserSimulatorBar } from './components/UserSimulatorBar';
import { isLocalDemoFrontend } from './utils/runtimeEnvironment';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { EmergencyRecoveryModal } from './components/EmergencyRecoveryModal';
import { IndicadoresPage } from './pages/IndicadoresPage';
import { PortalAccessRedirect } from './components/PortalAccessRedirect';
import { getPortalSemanticRootVars } from './utils/portalSemanticTokens';

const HomePage = lazy(() => import('./pages/HomePage').then((module) => ({ default: module.HomePage })));
const PortalTutorialPage = lazy(() => import('./pages/PortalTutorialPage').then((module) => ({ default: module.PortalTutorialPage })));
const FluxoTccPage = lazy(() => import('./pages/FluxoTccPage').then((module) => ({ default: module.FluxoTccPage })));
const InformacoesGeraisTccPage = lazy(() => import('./pages/InformacoesGeraisTccPage').then((module) => ({ default: module.InformacoesGeraisTccPage })));
const PortalReplicationPage = lazy(() => import('./pages/PortalReplicationPage').then((module) => ({ default: module.PortalReplicationPage })));
const MeusProcessosPage = lazy(() => import('./pages/MeusProcessosPage').then((module) => ({ default: module.MeusProcessosPage })));
const ProcessoDetailPage = lazy(() => import('./pages/ProcessoDetailPage').then((module) => ({ default: module.ProcessoDetailPage })));
const WizardCadastroPage = lazy(() => import('./pages/WizardCadastroPage').then((module) => ({ default: module.WizardCadastroPage })));
const AgendaPage = lazy(() => import('./pages/AgendaPage').then((module) => ({ default: module.AgendaPage })));
const AvaliacoesPage = lazy(() => import('./pages/AvaliacoesPage').then((module) => ({ default: module.AvaliacoesPage })));
const DocumentosPage = lazy(() => import('./pages/DocumentosPage').then((module) => ({ default: module.DocumentosPage })));
const CoordenadorPage = lazy(() => import('./pages/CoordenadorPage').then((module) => ({ default: module.CoordenadorPage })));
const ConfiguracoesPage = lazy(() => import('./pages/ConfiguracoesPage').then((module) => ({ default: module.ConfiguracoesPage })));
const AuditLogsPage = lazy(() => import('./pages/AuditLogsPage').then((module) => ({ default: module.AuditLogsPage })));
const AstenLogsPage = lazy(() => import('./pages/AstenLogsPage').then((module) => ({ default: module.AstenLogsPage })));
const ComoChegarPage = lazy(() => import('./pages/ComoChegarPage').then((module) => ({ default: module.ComoChegarPage })));

function PageLoadingFallback() {
  return (
    <div className="portal-route-loading" role="status" aria-live="polite" aria-label="Carregando conteúdo">
      <span className="portal-route-loading__indicator" aria-hidden="true" />
      <span>Carregando conteúdo…</span>
    </div>
  );
}

export default function App() {
  const [currentTab, setCurrentTab] = useState('home');
  const [loginRequest, setLoginRequest] = useState(0);
  const [openEmailLinksInSettings, setOpenEmailLinksInSettings] = useState(false);
  const [selectedProcessId, setSelectedProcessId] = useState<string | null>(null);
  const [selectedProcessReadOnly, setSelectedProcessReadOnly] = useState<boolean>(false);
  const [isOpenMobileSidebar, setIsOpenMobileSidebar] = useState(false);
  const [isEmergencyModalOpen, setIsEmergencyModalOpen] = useState(false);
  const [isRegistrationModalOpen, setIsRegistrationModalOpen] = useState(false);
  const [emergencySecretKeyParam] = useState('');
  const processDialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const handleSelectProcess = (id: string, readOnly = false) => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setProcessLink(id,null,true);
    setSelectedProcessId(id);
    setSelectedProcessReadOnly(readOnly);
  };

  const handleCloseProcess = () => {
    setProcessLink(null);
    setSelectedProcessId(null);
    window.setTimeout(() => previousFocusRef.current?.focus(), 0);
  };

  const handleNavigate = (tab: string, openEmailLinks = false) => {
    if(tab!=='acessar-portal')setProcessLink(null);
    setSelectedProcessId(null);
    setOpenEmailLinksInSettings(openEmailLinks);
    if (tab === 'novo-processo') {
      setIsRegistrationModalOpen(true);
      return;
    }
    setIsRegistrationModalOpen(false);
    if (tab === 'acessar-portal') setLoginRequest(request => request + 1);
    setCurrentTab(tab);
  };

  useEffect(()=>{
    const open=(event:Event)=>{const link=(event as CustomEvent).detail;setSelectedProcessId(link?.id||null);setSelectedProcessReadOnly(Boolean(link?.readOnly));};
    window.addEventListener('portal:open-process',open);return()=>window.removeEventListener('portal:open-process',open);
  },[]);

  useEffect(()=>{
    const requestLogin=()=>{setIsRegistrationModalOpen(false);setCurrentTab(current=>['home','calendario','biblioteca'].includes(current)?current:'home');};
    window.addEventListener('portal:request-login',requestLogin);
    return()=>window.removeEventListener('portal:request-login',requestLogin);
  },[]);

  useEffect(() => {
    const navigate = (event: Event) => handleNavigate(String((event as CustomEvent).detail || 'home'));
    window.addEventListener('portal:navigate', navigate);
    return () => window.removeEventListener('portal:navigate', navigate);
  }, []);

  useEffect(() => {
    if (!selectedProcessId) return;
    processDialogRef.current?.focus();
    const dialog = processDialogRef.current;
    if (dialog) return registerModalEscape(dialog, handleCloseProcess);
  }, [selectedProcessId]);

  const renderMainTab = () => {
    switch (currentTab) {
      case 'home':
      case 'calendario':
        return <HomePage initialPublicTab="calendario" onNavigate={handleNavigate} />;
      case 'biblioteca':
        return <HomePage initialPublicTab="biblioteca" onNavigate={handleNavigate} />;
      case 'tutorial':
        return <PortalTutorialPage onNavigate={handleNavigate} />;
      case 'fluxo-tcc':
        return <FluxoTccPage />;
      case 'informacoes-gerais':
        return <InformacoesGeraisTccPage onNavigate={handleNavigate} />;
      case 'replicar':
        return <PortalReplicationPage />;
      case 'acessar-portal':
        return <HomePage onNavigate={handleNavigate} loginRequest={loginRequest} />;
      case 'meus-processos':
        return <MeusProcessosPage onSelectProcess={(id) => handleSelectProcess(id, false)}
          onNavigateToWizard={() => handleNavigate('novo-processo')}
          onManageEmailLinks={() => handleNavigate('configuracoes', true)} />;
      case 'novo-processo':
        return <WizardCadastroPage onSuccess={(newId) => handleSelectProcess(newId, false)} onCancel={() => handleNavigate('meus-processos')} />;
      case 'agenda':
        return <AgendaPage onSelectProcess={(id) => handleSelectProcess(id, true)} />;
      case 'avaliacoes':
        return <AvaliacoesPage onSelectProcess={(id) => handleSelectProcess(id, false)} />;
      case 'documentos':
        return <DocumentosPage onSelectProcess={(id) => handleSelectProcess(id, false)} />;
      case 'coordenador':
        return <CoordenadorPage onSelectProcess={(id) => handleSelectProcess(id, false)} />;
      case 'configuracoes':
        return <ConfiguracoesPage openEmailLinks={openEmailLinksInSettings} />;
      case 'logs':
        return <AuditLogsPage />;
      case 'asten-logs':
        return <AstenLogsPage />;
      case 'analise':
      case 'indicadores':
        return <IndicadoresPage />;
      case 'como-chegar':
        return <ComoChegarPage />;
      default:
        return <HomePage onNavigate={handleNavigate} />;
    }
  };

  return (
    <AuthProvider>
      <PortalLiveSync pauseAnonymous={currentTab === 'biblioteca' && !selectedProcessId} viewingPublicData={Boolean(selectedProcessId) ||
        !['tutorial', 'fluxo-tcc', 'informacoes-gerais', 'como-chegar', 'replicar'].includes(currentTab)} />
      <PortalDialogs />
      <PortalOperationStatus />
      <PortalAccessRedirect />
      <ProcessDeepLink />
      <div id="portal-app-root" className="min-h-screen flex flex-col font-sans antialiased text-slate-900" style={{ ...getPortalSemanticRootVars(), backgroundColor: 'var(--portal-surface-page)' }}>
        {isLocalDemoFrontend() && <UserSimulatorBar />}

        <div className="flex-1 flex overflow-hidden">
          <Sidebar
            currentTab={currentTab}
            setCurrentTab={handleNavigate}
            isOpenMobile={isOpenMobileSidebar}
            setIsOpenMobile={setIsOpenMobileSidebar}
          />

          <div className="flex-1 flex flex-col min-w-0 overflow-y-auto">
            <Header
              isMobileSidebarOpen={isOpenMobileSidebar}
              onOpenMobileSidebar={() => setIsOpenMobileSidebar(true)}
              onGoHome={() => {
                setProcessLink(null);
                setSelectedProcessId(null);
                setCurrentTab('home');
              }}
              title={
                selectedProcessId ? 'Detalhes do Trabalho de TCC'
                  : currentTab === 'home' ? 'Página Inicial Pública'
                  : currentTab === 'tutorial' ? 'Como usar o Portal'
                  : currentTab === 'fluxo-tcc' ? 'Fluxo do TCC'
                  : currentTab === 'informacoes-gerais' ? 'Informações gerais do TCC'
                  : currentTab === 'replicar' ? 'Replicar o Portal'
                  : currentTab === 'como-chegar' ? 'Como chegar'
                  : currentTab === 'acessar-portal' ? 'Acesso ao Portal'
                  : currentTab === 'meus-processos' ? 'Meus Trabalhos de TCC'
                  : currentTab === 'novo-processo' ? 'Cadastrar Trabalho de TCC'
                  : currentTab === 'agenda' ? 'Agenda de Defesas'
                  : currentTab === 'avaliacoes' ? 'Conceito e Ata'
                  : currentTab === 'documentos' ? 'Documentos'
                  : currentTab === 'coordenador' ? 'Área do Presidente'
                  : currentTab === 'configuracoes' ? 'Configurações & Modelos de Arquivos'
                  : currentTab === 'logs' ? 'Registro de Logs'
                  : currentTab === 'asten-logs' ? 'Registros de Assinatura'
                  : (currentTab === 'analise' || currentTab === 'indicadores') ? 'Indicadores'
                  : 'Portal de TCC'
              }
            />

            <main className={`portal-page-main flex-1 w-full min-h-[500px] ${['logs','asten-logs'].includes(currentTab) ? 'p-0 max-w-none' : 'p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto'}`}>
              <PortalErrorBoundary key={currentTab}><Suspense fallback={<PageLoadingFallback />}>{renderMainTab()}</Suspense></PortalErrorBoundary>
            </main>

            <Footer />
          </div>
        </div>

        {selectedProcessId && (
          <div className="portal-modal-backdrop fixed inset-0 z-[1000001] flex items-start justify-center overflow-y-auto px-[clamp(8px,3vw,96px)] py-2 animate-fadeIn sm:py-4 md:py-6" onClick={handleCloseProcess}>
            <div
              ref={processDialogRef}
              role="dialog"
              aria-modal="true"
              aria-label="Detalhes do Trabalho de TCC"
              aria-labelledby="process-detail-title"
              tabIndex={-1}
              className="portal-standard-modal portal-process-dialog relative my-2 min-w-0 w-full overflow-hidden animate-in zoom-in-95 duration-150 sm:my-4"
              style={{ backgroundColor: 'var(--portal-surface-panel)' }}
              onClick={(event) => event.stopPropagation()}
            >
              <div
                className="portal-process-dialog-body max-h-[calc(100dvh-64px)] overflow-y-auto custom-scrollbar"
                style={{ backgroundColor: 'var(--portal-surface-page)' }}
              >
                <PortalErrorBoundary key={`${selectedProcessId}:${selectedProcessReadOnly}`}><Suspense fallback={<PageLoadingFallback />}>
                  <ProcessoDetailPage processId={selectedProcessId} readOnly={selectedProcessReadOnly} onBack={handleCloseProcess} isModal={true} />
                </Suspense></PortalErrorBoundary>
              </div>
            </div>
          </div>
        )}

        <PortalModalShell
          open={isRegistrationModalOpen}
          onClose={() => setIsRegistrationModalOpen(false)}
          title="Cadastrar Trabalho de TCC"
          icon={GraduationCap}
          maxWidthClass="max-w-6xl"
          heightClass="max-h-[92vh]"
          bodyClassName="p-3 sm:p-4"
        >
          <PortalErrorBoundary key="registration-modal">
            <Suspense fallback={<PageLoadingFallback />}>
              <WizardCadastroPage
                onSuccess={(newId) => {
                  setIsRegistrationModalOpen(false);
                  handleSelectProcess(newId, false);
                }}
                onCancel={() => setIsRegistrationModalOpen(false)}
              />
            </Suspense>
          </PortalErrorBoundary>
        </PortalModalShell>

        <EmergencyRecoveryModal isOpen={isEmergencyModalOpen} onClose={() => setIsEmergencyModalOpen(false)} defaultSecretKey={emergencySecretKeyParam} />
      </div>
    </AuthProvider>
  );
}
