import { matchesInstitution } from './institutionName';
import {TABLE_PREFERENCE_EVENT} from './tablePreferences';
import { normalizePortalTableText, readPortalHeaderLabel, slugPortalTableText, stableTableIdentity } from './portalTableIdentity';

type TableState = {
  filters: Map<string, Set<string>>;
  sortKey?: string;
  sortDirection?: 'asc' | 'desc';
};

const tableState = new WeakMap<HTMLTableElement, TableState>();
const WIDTH_PREFIX = 'portal_table_widths_';
const WRAP_PREFIX = 'portal_table_wrap_';
const LEGACY_WIDTH_PREFIX = 'portal_tcc_v1043_widths_';
const LEGACY_WRAP_PREFIX = 'portal_tcc_v1043_wrap_';
const MIN_WIDTH = 72;
const MAX_WIDTH = 720;
export const PORTAL_MANAGED_COLUMN_EVENT = 'portal:managed-column-change';
export type ManagedColumnChange =
  | {columnKey:string; sort:'asc'|'desc'}
  | {columnKey:string; values:string[]|null};

/** Filtering and pagination share this rule; a different page is still exportable. */
export function isPortalTableRowFilteredOut(row: HTMLTableRowElement) {
  return row.classList.contains('portal-core-filter-hidden')
    || row.dataset.portalFilterHidden === 'true'
    || row.hidden
    || row.style.display === 'none';
}

let activePopup: HTMLElement | null = null;
let activeButton: HTMLButtonElement | null = null;
let activePopupCleanup: (() => void) | null = null;
let activeResize: {table:HTMLTableElement; cancel:()=>void} | null = null;

/** Route changes can detach a sheet before pointerup or popup dismissal. */
export function cleanupDetachedPortalTableInteractions(){
  if(activeButton&&!activeButton.isConnected)closePortalTablePopup();
  if(activeResize&&!activeResize.table.isConnected)activeResize.cancel();
}
export function cleanupPortalTableInteractions(){
  closePortalTablePopup();
  activeResize?.cancel();
}





export function closePortalTablePopup() {
  activePopupCleanup?.();
  activePopupCleanup = null;
  activePopup?.remove();
  activePopup = null;
  activeButton?.setAttribute('aria-expanded', 'false');
  activeButton = null;
}

function keyForHeader(header: HTMLTableCellElement, index: number) {
  const explicit = header.dataset.portalColumnKey?.trim();
  if (explicit) {
    const identity = `key:${slugPortalTableText(explicit)}`;
    if (header.dataset.portalCoreColumnKey !== identity) header.dataset.portalCoreColumnKey = identity;
    return identity;
  }

  if (!header.dataset.portalCoreColumnKey || header.dataset.portalCoreColumnKey.startsWith('key:')) {
    header.dataset.portalCoreColumnKey =
      `fallback:${index}:${slugPortalTableText(readPortalHeaderLabel(header)) || `coluna-${index + 1}`}`;
  }
  return header.dataset.portalCoreColumnKey;
}

function cellValue(row: HTMLTableRowElement, index: number) {
  const cell = row.cells[index];
  const institution = cell?.querySelector('[data-portal-institution]');
  if (institution && !cell.dataset.portalFilterValue) {
    const name = institution.previousElementSibling?.textContent?.trim();
    return [name, institution.textContent?.trim()].filter(Boolean).join(' · ') || '—';
  }
  return (cell?.dataset.portalFilterValue || cell?.textContent || '—').replace(/\s+/g, ' ').trim() || '—';
}

function comparable(value: string): string | number {
  const date = value.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
  if (date) return Number(`${date[3]}${date[2]}${date[1]}`);
  const stage = value.match(/^Etapa\s+(\d+(?:[.,]\d+)?)/i);
  if (stage) return Number(stage[1].replace(',', '.'));
  const percent = value.match(/^(-?\d+(?:[.,]\d+)?)\s*%$/);
  if (percent) return Number(percent[1].replace(',', '.'));
  const pure = value.replace(/\./g, '').replace(',', '.');
  if (/^[-+]?\d+(?:\.\d+)?$/.test(pure)) return Number(pure);
  return value.toLocaleLowerCase('pt-BR');
}

function applyFilters(table: HTMLTableElement) {
  const state = tableState.get(table);
  if (!state) return;
  const headers = Array.from(table.tHead?.rows[0]?.cells || []) as HTMLTableCellElement[];
  Array.from(table.tBodies[0]?.rows || []).forEach((row) => {
    const visible = Array.from(state.filters.entries()).every(([key, allowed]) => {
      const index = headers.findIndex((header, idx) => keyForHeader(header, idx) === key);
      return index < 0 || allowed.has(cellValue(row, index));
    });
    row.classList.toggle('portal-core-filter-hidden', !visible);
  });
  headers.forEach((header, index) => {
    const active = header.dataset.portalManagedColumn === 'true'
      ? header.dataset.portalFilterSelected !== undefined
      : state.filters.has(keyForHeader(header, index));
    header.querySelector<HTMLButtonElement>('.portal-core-column-menu')?.setAttribute('data-filter-active', active ? 'true' : 'false');
  });
}

function sortRows(table: HTMLTableElement, key: string, index: number, direction: 'asc' | 'desc') {
  const state = tableState.get(table) || { filters: new Map<string, Set<string>>() };
  state.sortKey = key;
  state.sortDirection = direction;
  tableState.set(table, state);
  const body = table.tBodies[0];
  if (!body) return;
  const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
  const rows = Array.from(body.rows);
  rows.sort((a, b) => {
    const av = comparable(a.cells[index]?.dataset.portalSortValue || cellValue(a, index));
    const bv = comparable(b.cells[index]?.dataset.portalSortValue || cellValue(b, index));
    const result = typeof av === 'number' && typeof bv === 'number' ? av - bv : collator.compare(String(av), String(bv));
    if (result === 0 && a.dataset.portalRowId && b.dataset.portalRowId) {
      return a.dataset.portalRowId.localeCompare(b.dataset.portalRowId);
    }
    return direction === 'asc' ? result : -result;
  });
  rows.forEach((row) => body.appendChild(row));
  Array.from(table.tHead?.rows[0]?.cells || []).forEach((cell) => cell.removeAttribute('aria-sort'));
  table.tHead?.rows[0]?.cells[index]?.setAttribute('aria-sort', direction === 'asc' ? 'ascending' : 'descending');
  applyFilters(table);
}

/** Apply the visible sheet's column filters and ordering to an export table. */
export function copyPortalTableView(source: HTMLTableElement | null, target: HTMLTableElement) {
  const state = source && tableState.get(source);
  if (!state) return;
  const sourceKeys = new Set(Array.from(source.tHead?.rows[0]?.cells || [], keyForHeader));
  const filters = new Map([...state.filters].filter(([key]) => sourceKeys.has(key)));
  tableState.set(target, {filters});
  const index = Array.from(target.tHead?.rows[0]?.cells || []).findIndex((header, i) =>
    keyForHeader(header, i) === state.sortKey);
  if (index >= 0 && state.sortKey && state.sortDirection && sourceKeys.has(state.sortKey)) {
    sortRows(target, state.sortKey, index, state.sortDirection);
  } else {
    applyFilters(target);
  }
}

function menuButton(label: string, className: string, onClick: () => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    onClick();
  });
  return button;
}

function openColumnMenu(table: HTMLTableElement, header: HTMLTableCellElement, anchor: HTMLButtonElement) {
  closePortalTablePopup();
  const state = tableState.get(table) || { filters: new Map<string, Set<string>>() };
  tableState.set(table, state);
  const index = header.cellIndex;
  const key = keyForHeader(header, index);
  const label = readPortalHeaderLabel(header);
  const options = header.dataset.portalFilterOptions?.split('|')
    ?? Array.from(table.tBodies[0]?.rows || [], (row) => cellValue(row, index));
  const values = Array.from(new Set(options))
    .sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' }));
  const managedKey = header.dataset.portalManagedColumn === 'true' ? header.dataset.portalColumnKey : undefined;
  let managedValues = header.dataset.portalFilterSelected === undefined
    ? undefined
    : new Set(header.dataset.portalFilterSelected.split('|').filter(Boolean));
  const selectedValues = () => managedKey ? managedValues : state.filters.get(key);
  const change = (detail:ManagedColumnChange) =>
    table.dispatchEvent(new CustomEvent(PORTAL_MANAGED_COLUMN_EVENT,{detail,bubbles:true}));
  const selectValues = (selection?:Set<string>) => {
    if (managedKey) {
      managedValues = selection;
      change({columnKey:managedKey,values:selection ? [...selection] : null});
    } else {
      if (selection) state.filters.set(key,selection);
      else state.filters.delete(key);
      applyFilters(table);
    }
  };
  const sort = (direction:'asc'|'desc') => {
    if (managedKey) change({columnKey:managedKey,sort:direction});
    else sortRows(table,key,header.cellIndex,direction);
    closePortalTablePopup();
  };

  const popup = document.createElement('div');
  popup.className = 'portal-core-column-popup';
  popup.setAttribute('role', 'dialog');
  popup.setAttribute('aria-label', `Ordenar e filtrar ${label}`);

  const title = document.createElement('div');
  title.className = 'portal-core-popup-title';
  title.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16"></path><path d="M7 12h10"></path><path d="M10 18h4"></path></svg><span></span>';
  const titleText = title.querySelector('span');
  if (titleText) titleText.textContent = label;
  popup.appendChild(title);

  const sortActions = document.createElement('div');
  sortActions.className = 'portal-core-sort-actions';
  sortActions.append(
    menuButton('Ordenar A → Z / menor → maior', 'portal-core-menu-action', () => {
      sort('asc');
    }),
    menuButton('Ordenar Z → A / maior → menor', 'portal-core-menu-action', () => {
      sort('desc');
    }),
  );
  popup.appendChild(sortActions);

  const filterTitle = document.createElement('div');
  filterTitle.className = 'portal-core-filter-title';
  filterTitle.textContent = 'Filtrar';
  popup.appendChild(filterTitle);

  const selectionActions = document.createElement('div');
  selectionActions.className = 'portal-core-selection-actions';
  const selectAll = menuButton('Selecionar tudo', 'portal-core-selection-action', () => {
    selectValues();
    renderValues(search.value);
  });
  const clearAll = menuButton('Limpar tudo', 'portal-core-selection-action', () => {
    selectValues(new Set());
    renderValues(search.value);
  });
  selectionActions.append(selectAll, clearAll);
  popup.appendChild(selectionActions);

  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'portal-core-filter-search';
  search.placeholder = 'Buscar valor…';
  popup.appendChild(search);

  const list = document.createElement('div');
  list.className = 'portal-core-filter-values';
  popup.appendChild(list);

  const hasInstitutions = table.querySelector(`tbody td:nth-child(${index + 1}) [data-portal-institution]`) !== null;
  const renderValues = (term = '') => {
    list.replaceChildren();
    const allowed = selectedValues();
    const normalizedTerm = normalizePortalTableText(term);
    values
      .filter((value) => {
        const separator = hasInstitutions ? value.lastIndexOf(' · ') : -1;
        if (separator < 0) return normalizePortalTableText(value).includes(normalizedTerm);
        return normalizePortalTableText(value.slice(0, separator)).includes(normalizedTerm)
          || matchesInstitution(value.slice(separator + 3), normalizedTerm);
      })
      .forEach((value) => {
        const labelNode = document.createElement('label');
        labelNode.className = 'portal-core-filter-value';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = !allowed || allowed.has(value);
        checkbox.addEventListener('change', () => {
          const next = new Set(selectedValues() ?? values);
          if (checkbox.checked) next.add(value);
          else next.delete(value);
          selectValues(next.size === values.length ? undefined : next);
          renderValues(search.value);
        });
        const text = document.createElement('span');
        text.textContent = value;
        labelNode.append(checkbox, text);
        list.appendChild(labelNode);
      });
  };

  search.addEventListener('input', () => renderValues(search.value));
  renderValues();

  const footer = document.createElement('div');
  footer.className = 'portal-core-popup-footer';
  footer.append(
    menuButton('Limpar filtro', 'portal-core-clear-filter', () => {
      selectValues();
      renderValues(search.value);
    }),
    menuButton('Concluir', 'portal-core-done', closePortalTablePopup),
  );
  popup.appendChild(footer);
  document.body.appendChild(popup);

  activePopup = popup;
  activeButton = anchor;
  anchor.setAttribute('aria-expanded', 'true');

  const handleOutsidePointerDown = (event: PointerEvent) => {
    const target = event.target as Node | null;
    if (!target || popup.contains(target) || anchor.contains(target)) return;
    closePortalTablePopup();
  };
  const handleEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') closePortalTablePopup();
  };
  document.addEventListener('pointerdown', handleOutsidePointerDown, true);
  document.addEventListener('keydown', handleEscape, true);
  activePopupCleanup = () => {
    document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
    document.removeEventListener('keydown', handleEscape, true);
  };

  const rect = anchor.getBoundingClientRect();
  const width = 320;
  const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));
  let top = rect.bottom + 6;
  if (top + 460 > window.innerHeight) top = Math.max(12, rect.top - 460);
  popup.style.left = `${left}px`;
  popup.style.top = `${top}px`;
  window.setTimeout(() => search.focus(), 0);
}

function tableKey(table: HTMLTableElement) {
  if (!table.dataset.portalCoreTableKey) {
    table.dataset.portalCoreTableKey = stableTableIdentity(table);
  }
  return table.dataset.portalCoreTableKey;
}

function widthStorageKey(table: HTMLTableElement) {
  return `${WIDTH_PREFIX}${tableKey(table)}`;
}

function legacyWidthStorageKey(table: HTMLTableElement) {
  return `${LEGACY_WIDTH_PREFIX}${tableKey(table)}`;
}

function wrapStorageKey(table: HTMLTableElement) {
  return `${WRAP_PREFIX}${tableKey(table)}`;
}

function legacyWrapStorageKey(table: HTMLTableElement) {
  return `${LEGACY_WRAP_PREFIX}${tableKey(table)}`;
}

function readWidths(table: HTMLTableElement): Record<string, number> {
  try {
    const currentKey = widthStorageKey(table);
    const current = localStorage.getItem(currentKey);
    if (current) return JSON.parse(current);

    const legacyKey = legacyWidthStorageKey(table);
    const legacy = localStorage.getItem(legacyKey);
    if (!legacy) return {};

    const parsed = JSON.parse(legacy);
    localStorage.setItem(currentKey, JSON.stringify(parsed));
    localStorage.removeItem(legacyKey);
    return parsed;
  } catch {
    return {};
  }
}

function readWrapMode(table: HTMLTableElement) {
  try {
    const currentKey = wrapStorageKey(table);
    const current = localStorage.getItem(currentKey);
    if (current) return current;

    const legacyKey = legacyWrapStorageKey(table);
    const legacy = localStorage.getItem(legacyKey);
    if (!legacy) return null;

    localStorage.setItem(currentKey, legacy);
    localStorage.removeItem(legacyKey);
    return legacy;
  } catch {
    return null;
  }
}

function applyColumnWidth(table: HTMLTableElement, index: number, width: number) {
  const px = `${Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(width)))}px`;
  const header = table.tHead?.rows[0]?.cells[index] as HTMLTableCellElement | undefined;
  const hasResponsiveRecords = table.classList.contains('portal-responsive-records');
  if (header) header.dataset.portalResized = 'true';
  const cells = Array.from(table.tBodies).flatMap((body) =>
    Array.from(body.rows, (row) => row.cells[index]),
  );
  [header, ...cells].forEach((cell) => {
    if (!cell) return;
    if (hasResponsiveRecords) {
      cell.dataset.portalResized = 'true';
      cell.style.setProperty('--portal-record-column-width', px);
    } else {
      cell.style.width = cell.style.minWidth = cell.style.maxWidth = px;
    }
  });
}

function installResizer(table: HTMLTableElement, header: HTMLTableCellElement, index: number) {
  if (header.dataset.portalSelectionColumn === 'true' || header.querySelector(':scope > .portal-core-resizer')) return;
  const handle = document.createElement('span');
  handle.className = 'portal-core-resizer';
  handle.setAttribute('role', 'separator');
  handle.setAttribute('aria-orientation', 'vertical');
  handle.title = 'Arraste para alterar a largura da coluna';
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    activeResize?.cancel();
    const columnIndex = header.cellIndex;
    const startX = event.clientX;
    const startWidth = Math.max(MIN_WIDTH, header.getBoundingClientRect().width);
    document.documentElement.classList.add('portal-core-resizing');
    const onMove = (moveEvent: PointerEvent) => applyColumnWidth(table, columnIndex, startWidth + moveEvent.clientX - startX);
    const release = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
      document.documentElement.classList.remove('portal-core-resizing');
      if(activeResize?.cancel===cancel)activeResize=null;
    };
    const cancel = () => release();
    const onUp = () => {
      release();
      if(!table.isConnected)return;
      const widths = readWidths(table);
      widths[keyForHeader(header, columnIndex)] = Math.round(header.getBoundingClientRect().width);
      try { localStorage.setItem(widthStorageKey(table), JSON.stringify(widths)); } catch {}
      window.dispatchEvent(new CustomEvent(TABLE_PREFERENCE_EVENT, {detail: {key: tableKey(table)}}));
    };
    activeResize={table,cancel};
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp, { once: true });
    document.addEventListener('pointercancel', cancel, { once:true });
    window.addEventListener('blur', cancel, { once:true });
  });
  header.appendChild(handle);
}

function restoreWidths(table: HTMLTableElement) {
  const widths = readWidths(table);
  Array.from(table.tHead?.rows[0]?.cells || []).forEach((cell, index) => {
    const header = cell as HTMLTableCellElement;
    const saved = widths[keyForHeader(header, index)];
    if (Number.isFinite(saved)) applyColumnWidth(table, index, saved);
    else if (header.dataset.portalResized === 'true') {
      delete header.dataset.portalResized;
      [header,...Array.from(table.tBodies).flatMap(body=>Array.from(body.rows).map(row=>row.cells[index]).filter(Boolean))].forEach(cell=>{
        cell.style.removeProperty('width');cell.style.removeProperty('min-width');cell.style.removeProperty('max-width');
      });
    }
  });
}

export function enhancePortalTable(table: HTMLTableElement) {
  const dialog = table.closest<HTMLElement>('[role="dialog"]');
  const sheetDialog = dialog?.dataset.portalSheetWorkspace === 'true';
  if ((dialog && !sheetDialog) || table.closest('.portal-core-column-popup') || table.closest('[data-portal-workspace-open="true"]')) return;
  const headerRow = table.tHead?.rows[0];
  if (!headerRow || headerRow.cells.length < 2 || !table.tBodies[0]) return;
  table.classList.add('portal-core-table');
  if (!tableState.has(table)) tableState.set(table, { filters: new Map() });
  Array.from(headerRow.cells).forEach((cell, index) => {
    const header = cell as HTMLTableCellElement;
    header.classList.add('portal-core-header-cell');
    keyForHeader(header, index);
    if (!header.dataset.portalCoreClickGuard && header.dataset.portalSelectionColumn !== 'true') {
      header.dataset.portalCoreClickGuard = 'true';
      header.addEventListener('click', (event) => {
        const target = event.target as HTMLElement;
        if (target.closest('.portal-core-column-menu,.portal-core-resizer,.portal-sheet-checkbox,input[type="checkbox"]')) return;
        event.stopPropagation();
      }, true);
    }
    if (header.dataset.portalSelectionColumn !== 'true' && !header.querySelector(':scope > .portal-core-column-menu')) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'portal-core-column-menu';
      const actionLabel = `Ordenar ou filtrar ${readPortalHeaderLabel(header)}`;
      button.title = actionLabel;
      button.setAttribute('aria-label', actionLabel);
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-expanded', 'false');
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>';
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (activeButton === button && activePopup) closePortalTablePopup();
        else openColumnMenu(table, header, button);
      });
      header.appendChild(button);
    }
    installResizer(table, header, index);
  });
  restoreWidths(table);
  const wrap = readWrapMode(table);
  table.classList.toggle('portal-core-nowrap', wrap === 'nowrap');
  applyFilters(table);
}
