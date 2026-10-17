import type { WorkspaceTab } from '../types';

const tabs: WorkspaceTab[] = ['Description', 'Submissions'];
const icons: Record<WorkspaceTab, string> = { Description: 'description', Submissions: 'history' };

interface WorkspaceTabsProps {
  activeTab: WorkspaceTab;
  onChange: (tab: WorkspaceTab) => void;
  compact?: boolean;
}

export function WorkspaceTabs({ activeTab, onChange, compact = false }: WorkspaceTabsProps) {
  return <nav className={`workspace-tabs ${compact ? 'is-compact' : ''}`} aria-label="Coding practice sections" role="tablist">
    {tabs.map((tab) => <button key={tab} type="button" role="tab" aria-selected={activeTab === tab} aria-label={tab} title={tab} className={`workspace-tab ${activeTab === tab ? 'active' : ''}`} onClick={() => onChange(tab)}><span className="material-symbols-outlined tab-icon" aria-hidden="true">{icons[tab]}</span><span className="workspace-tab-label">{compact ? '' : tab}</span></button>)}
  </nav>;
}
