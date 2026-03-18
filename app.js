/**
 * Kanban Board – Vanilla JavaScript (ES5 for maximum browser compatibility)
 * Runs in: IE11+, Edge, Chrome, Firefox, Safari, Opera
 *
 * Structure: Polyfills → Constants → Theme → Helpers → State → Data queries →
 * Board picker UI → Columns & cards rendering → Card modal → Alert/Confirm/Prompt → Events → Init
 */
(function () {
  'use strict';

  // ─── Polyfills (for older browsers, e.g. IE11) ──────────────────────────────
  if (!Array.prototype.find) {
    Array.prototype.find = function (predicate) {
      for (var i = 0; i < this.length; i++) {
        if (predicate(this[i], i, this)) return this[i];
      }
      return undefined;
    };
  }
  if (!Element.prototype.closest) {
    Element.prototype.closest = function (selector) {
      var el = this;
      var matches = el.matches || el.msMatchesSelector || el.webkitMatchesSelector;
      if (!matches) return null;
      do {
        if (el.nodeType === 1 && matches.call(el, selector)) return el;
        el = el.parentNode;
      } while (el && el !== document);
      return null;
    };
  }

  // ─── Constants ──────────────────────────────────────────────────────────────
  var STORAGE_KEY = 'kanban-vanilla-data';
  var THEME_KEY = 'kanban-theme';
  var DEFAULT_BOARD_TITLE = 'Mein Board';
  var MONTH_NAMES = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  var PRIORITY_LABELS = { low: 'Niedrig', medium: 'Mittel', high: 'Hoch', urgent: 'Dringend' };
  var DEFAULT_COLUMNS = [
    { title: 'Backlog', order: 0, color: '#64748b' },
    { title: 'In Arbeit', order: 1, color: '#0ea5e9' },
    { title: 'Erledigt', order: 2, color: '#22c55e' }
  ];
  var THEME_LIGHT = 'light';
  var THEME_DARK = 'dark';
  var PRIORITY_DEFAULT = 'medium';
  var DESCRIPTION_PREVIEW_LENGTH = 80;
  var DRAG_RESET_DELAY_MS = 100;
  var DEFAULT_COLUMN_COLOR = '#64748b';
  var DEFAULT_NEW_COLUMN_TITLE = 'Neue Spalte';
  var COLUMN_BORDER_FALLBACK_COLOR = '#3f3f46';
  var KEY_ENTER = 13;
  var KEY_ESC = 27;
  var KEY_SPACE = 32;
  var SEARCH_MAX_LENGTH = 200;
  var SEARCH_DEBOUNCE_MS = 280;
  var PROMPT_INPUT_MAX_LENGTH = 200;

  /** Map of DOM element IDs (avoids magic strings and simplifies refactoring). */
  var DOM = {
    themeToggle: 'themeToggle',
    boardPickerBtn: 'boardPickerBtn',
    boardPickerDropdown: 'boardPickerDropdown',
    boardPickerList: 'boardPickerList',
    currentBoardName: 'currentBoardName',
    newBoardName: 'newBoardName',
    addBoardBtn: 'addBoardBtn',
    boardTitle: 'boardTitle',
    searchInput: 'searchInput',
    searchResultCount: 'searchResultCount',
    boardArea: 'boardArea',
    priorityFilter: 'priorityFilter',
    columnsWrap: 'columnsWrap',
    addColumnBtn: 'addColumnBtn',
    modalBackdrop: 'modalBackdrop',
    modalTitle: 'modalTitle',
    editCardId: 'editCardId',
    editCardColumnId: 'editCardColumnId',
    cardTitle: 'cardTitle',
    cardDesc: 'cardDesc',
    cardPriority: 'cardPriority',
    cardDue: 'cardDue',
    cardTags: 'cardTags',
    cardSaveBtn: 'cardSaveBtn',
    cardDeleteBtn: 'cardDeleteBtn',
    modalClose: 'modalClose',
    modalCancelBtn: 'modalCancelBtn',
    alertBackdrop: 'alertBackdrop',
    alertTitle: 'alertTitle',
    alertMessage: 'alertMessage',
    alertInput: 'alertInput',
    alertCancelBtn: 'alertCancelBtn',
    alertConfirmBtn: 'alertConfirmBtn'
  };

  // ─── Theme (light/dark, persisted in localStorage) ──────────────────────────
  /** Returns the stored theme or 'light' if none/invalid. */
  function getStoredTheme() {
    try {
      var stored = localStorage.getItem(THEME_KEY);
      return stored === THEME_DARK || stored === THEME_LIGHT ? stored : THEME_LIGHT;
    } catch (e) { /* localStorage not available (e.g. private mode); use default */ return THEME_LIGHT; }
  }

  /** Applies theme to the document and persists it. */
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (e) { /* localStorage full or disabled; ignore */ }
  }

  /** Switches between light and dark theme. */
  function toggleTheme() {
    var current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === THEME_DARK ? THEME_LIGHT : THEME_DARK);
  }

  // ─── Helpers ────────────────────────────────────────────────────────────────
  /** Generates a short unique id (used for boards, columns, cards). */
  function generateId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2);
  }

  /** Escapes a string for safe use in HTML content (prevents XSS). */
  function escapeHtml(str) {
    if (!str) return '';
    var div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  /** Escapes a string for safe use in HTML attributes. */
  function escapeAttr(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  /** Returns the element with the given id (convenience wrapper). */
  function getEl(id) {
    return document.getElementById(id);
  }

  /** Trims and normalizes input (handles null/undefined). */
  function trimInput(value) {
    return (value || '').trim();
  }

  /**
   * Sanitizes and normalizes raw search input for safe use in filtering.
   * Trims, limits length (DoS prevention), collapses whitespace; never used in HTML (XSS-safe).
   */
  function normalizeSearchInput(raw) {
    if (raw == null) return '';
    var s = String(raw).trim();
    if (s.length > SEARCH_MAX_LENGTH) s = s.slice(0, SEARCH_MAX_LENGTH);
    return s.replace(/\s+/g, ' ').trim();
  }

  /** Returns the current search query from the input, sanitized and normalized. */
  function getSearchQuery() {
    var el = getEl(DOM.searchInput);
    return normalizeSearchInput(el ? el.value : '');
  }

  /** Returns a debounced version of fn that runs after ms of inactivity (reduces re-renders on fast typing). */
  function debounce(fn, ms) {
    var timeoutId;
    return function () {
      var self = this;
      var args = arguments;
      clearTimeout(timeoutId);
      timeoutId = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }

  // ─── State & persistence (localStorage) ─────────────────────────────────────
  /** Builds the initial state when no saved data exists. */
  function createInitialState() {
    var boardId = generateId();
    var now = new Date().toISOString();
    return {
      boards: [{ id: boardId, title: DEFAULT_BOARD_TITLE, createdAt: now, updatedAt: now }],
      columns: DEFAULT_COLUMNS.map(function (col) {
        return {
          id: generateId(),
          boardId: boardId,
          title: col.title,
          order: col.order,
          color: col.color
        };
      }),
      cards: [],
      activeBoardId: boardId
    };
  }

  /** Loads state from localStorage or returns initial state. */
  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var data = JSON.parse(raw);
        if (data.boards && data.boards.length > 0) return data;
      }
    } catch (e) { /* corrupted data or localStorage disabled; use defaults */ }
    return createInitialState();
  }

  /** Saves current state to localStorage. */
  function persistState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) { /* localStorage full or disabled; ignore */ }
  }

  var state = loadState();
  applyTheme(getStoredTheme());

  // ─── Data queries (read-only access to state) ───────────────────────────────
  /** Returns columns for the given board, sorted by order. */
  function getColumnsForBoard(boardId) {
    return state.columns
      .filter(function (column) { return column.boardId === boardId; })
      .sort(function (colA, colB) { return colA.order - colB.order; });
  }

  /** Returns only cards that belong to this column (columnId must match), sorted by creation date. */
  function getCardsForColumn(columnId) {
    return state.cards
      .filter(function (card) { return card && card.columnId === columnId; })
      .sort(function (cardA, cardB) { return new Date(cardA.createdAt) - new Date(cardB.createdAt); });
  }

  /**
   * True if the given text contains all search terms (AND, case-insensitive).
   * Reused for board title, column title; uses indexOf only (no regex, safe).
   */
  function textContainsAllTerms(text, normalizedSearchLower) {
    if (!normalizedSearchLower) return true;
    var terms = normalizedSearchLower.split(' ').filter(Boolean);
    if (terms.length === 0) return true;
    var textLower = (text || '').toLowerCase();
    for (var i = 0; i < terms.length; i++) {
      if (textLower.indexOf(terms[i]) === -1) return false;
    }
    return true;
  }

  /**
   * True if the card matches the normalized search query (title, description, tags, priority label).
   * Multi-term: every term must appear in at least one of these fields (AND).
   * Priority is searchable by its label (e.g. "Hoch", "Dringend", "Niedrig", "Mittel").
   */
  function cardMatchesSearch(card, normalizedSearchLower) {
    if (!normalizedSearchLower) return true;
    var terms = normalizedSearchLower.split(' ').filter(Boolean);
    if (terms.length === 0) return true;
    var titleLower = (card.title || '').toLowerCase();
    var descLower = (card.description || '').toLowerCase();
    var priorityKey = card.priority || PRIORITY_DEFAULT;
    var priorityLabelLower = (PRIORITY_LABELS[priorityKey] || priorityKey).toLowerCase();
    for (var i = 0; i < terms.length; i++) {
      var term = terms[i];
      var inTitle = titleLower.indexOf(term) !== -1;
      var inDesc = descLower.indexOf(term) !== -1;
      var inTags = card.tags && card.tags.some(function (t) { return (t || '').toLowerCase().indexOf(term) !== -1; });
      var inPriority = priorityLabelLower.indexOf(term) !== -1;
      if (!inTitle && !inDesc && !inTags && !inPriority) return false;
    }
    return true;
  }

  /** True if the column title contains all search terms (for app-wide search). */
  function columnTitleMatchesSearch(column, normalizedSearchLower) {
    return column && textContainsAllTerms(column.title, normalizedSearchLower);
  }

  /** True if the board title contains all search terms (for app-wide search). */
  function boardTitleMatchesSearch(board, normalizedSearchLower) {
    return board && textContainsAllTerms(board.title, normalizedSearchLower);
  }

  /**
   * Filters cards by search and priority. Search matches card content (title, description, tags),
   * column title, or board title so that all visible words in the app are searchable.
   */
  function filterCards(cards, normalizedSearch, priorityFilter, column, board) {
    var searchLower = normalizeSearchInput(normalizedSearch).toLowerCase();
    var priority = trimInput(priorityFilter);
    var hasSearch = searchLower.length > 0;
    return cards.filter(function (card) {
      var matchSearch = !hasSearch
        ? true
        : (cardMatchesSearch(card, searchLower) ||
           columnTitleMatchesSearch(column, searchLower) ||
           boardTitleMatchesSearch(board, searchLower));
      var cardPriority = card.priority || PRIORITY_DEFAULT;
      var matchPriority = !priority || cardPriority === priority;
      return matchSearch && matchPriority;
    });
  }

  /** Returns the currently selected board. */
  function getActiveBoard() {
    return state.boards.find(function (board) { return board.id === state.activeBoardId; });
  }

  /** Returns counts per priority for all cards on the active board (low, medium, high, urgent). */
  function getCardCountsByPriority() {
    var boardId = state.activeBoardId;
    var counts = { low: 0, medium: 0, high: 0, urgent: 0 };
    if (!boardId) return counts;
    var columns = getColumnsForBoard(boardId);
    var columnIds = [];
    for (var i = 0; i < columns.length; i++) columnIds.push(columns[i].id);
    for (var j = 0; j < state.cards.length; j++) {
      var card = state.cards[j];
      if (card && columnIds.indexOf(card.columnId) !== -1) {
        var p = card.priority || PRIORITY_DEFAULT;
        if (counts[p] !== undefined) counts[p]++;
      }
    }
    return counts;
  }

  /** Updates the priority filter dropdown option labels to show card count per priority. */
  function updatePriorityFilterCounts() {
    var selectEl = getEl(DOM.priorityFilter);
    if (!selectEl) return;
    var counts = getCardCountsByPriority();
    var total = counts.low + counts.medium + counts.high + counts.urgent;
    var options = selectEl.options;
    for (var i = 0; i < options.length; i++) {
      var opt = options[i];
      var val = (opt.value || '').trim();
      if (val === '') {
        opt.textContent = 'Alle Prioritäten (' + total + ')';
      } else if (val === 'low') {
        opt.textContent = PRIORITY_LABELS.low + ' (' + counts.low + ')';
      } else if (val === 'medium') {
        opt.textContent = PRIORITY_LABELS.medium + ' (' + counts.medium + ')';
      } else if (val === 'high') {
        opt.textContent = PRIORITY_LABELS.high + ' (' + counts.high + ')';
      } else if (val === 'urgent') {
        opt.textContent = PRIORITY_LABELS.urgent + ' (' + counts.urgent + ')';
      }
    }
  }

  /** Returns the board with the given id, or undefined. */
  function getBoardById(id) {
    return state.boards.find(function (board) { return board.id === id; });
  }

  /** Returns the card with the given id, or undefined. */
  function getCardById(id) {
    return state.cards.find(function (card) { return card.id === id; });
  }

  // ─── Board picker UI (dropdown to switch/create/rename/delete boards) ───────
  /** Hides the board picker dropdown and updates aria. */
  function closeBoardPickerDropdown() {
    var dropdown = getEl(DOM.boardPickerDropdown);
    var btn = getEl(DOM.boardPickerBtn);
    if (dropdown) dropdown.setAttribute('hidden', '');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  /** Builds the HTML for one board entry in the picker list. */
  function buildBoardPickerItemHtml(board) {
    return '<span>' + escapeHtml(board.title) + '</span>' +
      '<div class="board-picker-item-actions">' +
      '<button type="button" data-action="rename" data-board-id="' + escapeAttr(board.id) + '" title="Umbenennen">✎</button>' +
      '<button type="button" class="del" data-action="delete" data-board-id="' + escapeAttr(board.id) + '" title="Löschen">×</button>' +
      '</div>';
  }

  /** Handles click on a board item (select board; ignore clicks on rename/delete). */
  function onBoardItemClick(div, board) {
    div.addEventListener('click', function (e) {
      if (e.target.tagName === 'BUTTON') return; // let rename/delete buttons handle their own click
      state.activeBoardId = board.id;
      persistState();
      closeBoardPickerDropdown();
      renderAll();
    });
  }

  /** Binds rename action to all rename buttons in the board list (IIFE for correct closure). */
  function bindBoardRename(listEl) {
    var renameBtns = listEl.querySelectorAll('[data-action="rename"]');
    for (var i = 0; i < renameBtns.length; i++) {
      (function (btnEl) {
        btnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          var board = getBoardById(btnEl.getAttribute('data-board-id'));
          if (!board) return;
          showPrompt({
            title: 'Board umbenennen',
            defaultValue: board.title,
            placeholder: 'Name des Boards',
            onSubmit: function (title) {
              if (!trimInput(title)) return;
              board.title = trimInput(title);
              board.updatedAt = new Date().toISOString();
              persistState();
              renderAll();
            }
          });
        });
      })(renameBtns[i]);
    }
  }

  /** Removes a board and all its columns and cards from state; switches active board if needed. */
  function removeBoardFromState(boardId) {
    var columnIds = state.columns
      .filter(function (col) { return col.boardId === boardId; })
      .map(function (col) { return col.id; });
    state.boards = state.boards.filter(function (board) { return board.id !== boardId; });
    state.columns = state.columns.filter(function (col) { return col.boardId !== boardId; });
    state.cards = state.cards.filter(function (card) { return columnIds.indexOf(card.columnId) === -1; });
    if (state.activeBoardId === boardId && state.boards.length > 0) {
      state.activeBoardId = state.boards[0].id;
    }
  }

  /** Binds delete action to all delete buttons; prevents deleting the last board. */
  function bindBoardDelete(listEl) {
    var deleteBtns = listEl.querySelectorAll('[data-action="delete"]');
    for (var i = 0; i < deleteBtns.length; i++) {
      (function (btnEl) {
        btnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          var boardId = btnEl.getAttribute('data-board-id');
          if (state.boards.length <= 1) return;
          var board = getBoardById(boardId);
          if (!board) return;
          showConfirm({
            title: 'Board löschen',
            message: '„' + board.title + '“ wirklich löschen? Alle Spalten und Karten gehen verloren.',
            confirmText: 'Löschen',
            danger: true,
            onConfirm: function () {
              removeBoardFromState(boardId);
              persistState();
              closeBoardPickerDropdown();
              renderAll();
            }
          });
        });
      })(deleteBtns[i]);
    }
  }

  /** Renders the board picker list and binds rename/delete for each item. */
  function renderBoardPicker() {
    var listEl = getEl(DOM.boardPickerList);
    var currentNameEl = getEl(DOM.currentBoardName);
    var activeBoard = getActiveBoard();

    currentNameEl.textContent = activeBoard ? activeBoard.title : 'Board wählen';
    listEl.innerHTML = '';

    state.boards.forEach(function (board) {
      var div = document.createElement('div');
      div.className = 'board-picker-item' + (board.id === state.activeBoardId ? ' active' : '');
      div.setAttribute('role', 'option');
      div.setAttribute('aria-selected', board.id === state.activeBoardId);
      div.innerHTML = buildBoardPickerItemHtml(board);
      onBoardItemClick(div, board);
      listEl.appendChild(div);
    });

    bindBoardRename(listEl);
    bindBoardDelete(listEl);
  }

  // ─── Columns & cards rendering ──────────────────────────────────────────────
  /** Message shown when a column has no (matching) cards. */
  function getEmptyColumnHint(hasFilters) {
    return hasFilters
      ? 'Keine Karten entsprechen den Filtern.'
      : 'Noch keine Karten. Klicke auf „+ Karte hinzufügen“.';
  }

  /** Builds the HTML for a column header (title, count, rename/delete, add-card button). */
  function buildColumnHeaderHtml(col, cardCount) {
    return '<div class="column-header">' +
      '<span class="column-title">' + escapeHtml(col.title) + '</span>' +
      '<span class="column-count">' + cardCount + '</span>' +
      '<div class="column-actions">' +
      '<button type="button" data-action="rename-col" data-col-id="' + escapeAttr(col.id) + '" title="Umbenennen">✎</button>' +
      '<button type="button" class="del" data-action="delete-col" data-col-id="' + escapeAttr(col.id) + '" title="Löschen">×</button>' +
      '</div></div><div class="column-cards"></div>' +
      '<button type="button" class="column-add-card" data-column-id="' + escapeAttr(col.id) + '">+ Karte hinzufügen</button>';
  }

  /** Formats a due date for display; returns { text, className } with 'overdue' if past. */
  function formatDueDate(dateStr) {
    if (!dateStr) return { text: '', className: '' };
    var d = new Date(dateStr);
    var text = d.getDate() + '. ' + MONTH_NAMES[d.getMonth()];
    var className = d < new Date() ? ' overdue' : '';
    return { text: text, className: className };
  }

  /** Builds HTML for the tag list; all tags of the card are shown (no limit). */
  function buildCardTagsHtml(tags) {
    if (!tags || tags.length === 0) return '';
    var html = tags.map(function (t) { return '<span class="card-tag">' + escapeHtml(t) + '</span>'; }).join('');
    return '<div class="card-tags">' + html + '</div>';
  }

  /** Builds the HTML for a single card (priority, title, description preview, due date, tags). */
  function buildCardHtml(card) {
    var due = formatDueDate(card.dueDate);
    var desc = (card.description || '').slice(0, DESCRIPTION_PREVIEW_LENGTH);
    var descSuffix = (card.description || '').length > DESCRIPTION_PREVIEW_LENGTH ? '…' : '';
    var priority = card.priority || PRIORITY_DEFAULT;
    var label = PRIORITY_LABELS[priority] || priority;
    return '<div class="card-priority ' + priority + '">' + label + '</div>' +
      '<div class="card-title">' + escapeHtml(card.title) + '</div>' +
      (desc + descSuffix ? '<div class="card-desc">' + escapeHtml(desc + descSuffix) + '</div>' : '') +
      '<div class="card-meta">' +
      (due.text ? '<span class="card-due' + due.className + '">' + escapeHtml(due.text) + '</span>' : '') +
      buildCardTagsHtml(card.tags) + '</div>';
  }

  /** Flag to avoid opening the card modal immediately after a drag. */
  var cardJustDragged = false;

  /** Resets the drag flag after a short delay (so click after drop is ignored). */
  function resetDragFlag() {
    setTimeout(function () { cardJustDragged = false; }, DRAG_RESET_DELAY_MS);
  }

  /** Creates a card DOM element, wires click/keyboard and drag-and-drop. */
  function createCardElement(card) {
    var div = document.createElement('div');
    div.className = 'card border-priority-' + (card.priority || PRIORITY_DEFAULT);
    div.draggable = true;
    div.setAttribute('data-card-id', card.id);
    div.tabIndex = 0;
    div.innerHTML = buildCardHtml(card);

    div.addEventListener('click', function (e) {
      if (cardJustDragged) return;
      if (e.target.tagName === 'BUTTON') return;
      if (e.target === div || div.contains(e.target)) openCardModal(card.columnId, card);
    });
    div.addEventListener('keydown', function (e) {
      var key = e.keyCode || e.which;
      if (e.key === 'Enter' || key === KEY_ENTER || e.key === ' ' || key === KEY_SPACE) {
        e.preventDefault();
        if (!cardJustDragged) openCardModal(card.columnId, card);
      }
    });

    setupCardDragAndDrop(div, card);
    return div;
  }

  /** Attaches dragstart/dragend to a card element. */
  function setupCardDragAndDrop(el, card) {
    el.addEventListener('dragstart', function (e) {
      cardJustDragged = true;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', card.id);
      try { e.dataTransfer.setData('application/json', JSON.stringify({ cardId: card.id })); } catch (err) { /* some browsers reject custom MIME types */ }
      el.classList.add('dragging');
    });
    el.addEventListener('dragend', function () {
      el.classList.remove('dragging');
      var cols = document.querySelectorAll('.column');
      for (var i = 0; i < cols.length; i++) cols[i].classList.remove('drag-over');
      resetDragFlag();
    });
  }

  /** Makes a column a drop target: dragover, dragleave, drop. */
  function setupColumnDropZone(colEl, columnId) {
    colEl.addEventListener('dragover', function (e) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      colEl.classList.add('drag-over');
    });
    colEl.addEventListener('dragleave', function (e) {
      if (!colEl.contains(e.relatedTarget)) colEl.classList.remove('drag-over'); // only when actually leaving the column
    });
    colEl.addEventListener('drop', function (e) {
      e.preventDefault();
      colEl.classList.remove('drag-over');
      var cardId = e.dataTransfer.getData('text/plain');
      if (!cardId) return;
      var card = getCardById(cardId);
      if (!card || card.columnId === columnId) return;
      card.columnId = columnId;
      card.updatedAt = new Date().toISOString();
      persistState();
      renderAll();
    });
  }

  /** Binds the column rename button to open a prompt and update the column title. */
  function bindColumnRename(colEl, col) {
    var btn = colEl.querySelector('[data-action="rename-col"]');
    if (btn) btn.addEventListener('click', function () {
      showPrompt({
        title: 'Spalte umbenennen',
        defaultValue: col.title,
        placeholder: 'Name der Spalte',
        onSubmit: function (title) {
          if (!trimInput(title)) return;
          col.title = trimInput(title);
          persistState();
          renderAll();
        }
      });
    });
  }

  /** Binds the column delete button; removes column and its cards. */
  function bindColumnDelete(colEl, col) {
    var btn = colEl.querySelector('[data-action="delete-col"]');
    if (btn) btn.addEventListener('click', function () {
      showConfirm({
        title: 'Spalte löschen',
        message: '„' + col.title + '“ wirklich löschen? Alle Karten in dieser Spalte gehen verloren.',
        confirmText: 'Löschen',
        danger: true,
        onConfirm: function () {
          state.columns = state.columns.filter(function (c) { return c.id !== col.id; });
          state.cards = state.cards.filter(function (c) { return c.columnId !== col.id; });
          persistState();
          renderAll();
        }
      });
    });
  }

  /** Binds the "add card" button to open the modal for a new card in this column. */
  function bindColumnAddCard(colEl, col) {
    var btn = colEl.querySelector('.column-add-card');
    if (btn) btn.addEventListener('click', function () {
      openCardModal(col.id, null);
    });
  }

  /** Binds all column actions (rename, delete, add card). */
  function bindColumnActions(colEl, col) {
    bindColumnRename(colEl, col);
    bindColumnDelete(colEl, col);
    bindColumnAddCard(colEl, col);
  }

  /** Renders all columns for the active board, with filtered cards and empty hints; updates search result count. */
  function renderColumns() {
    var wrap = getEl(DOM.columnsWrap);
    var boardArea = getEl(DOM.boardArea);
    if (!wrap) return;
    var priorityEl = getEl(DOM.priorityFilter);
    var search = getSearchQuery();
    var priorityFilter = priorityEl ? trimInput(priorityEl.value) : '';
    var boardId = state.activeBoardId;

    if (!boardId) { wrap.innerHTML = ''; updateSearchResultCount(0, false); if (boardArea) boardArea.classList.remove('is-filtered'); return; }

    var activeBoard = getActiveBoard();
    var columns = getColumnsForBoard(boardId);
    var hasFilters = !!(search || priorityFilter);
    var totalMatches = 0;
    wrap.innerHTML = '';

    columns.forEach(function (col) {
      var allCardsInColumn = getCardsForColumn(col.id);
      var cards = filterCards(allCardsInColumn, search, priorityFilter, col, activeBoard);
      var columnId = col.id;
      totalMatches += cards.length;

      var colEl = document.createElement('div');
      colEl.className = 'column';
      colEl.setAttribute('data-column-id', columnId);
      colEl.style.setProperty ? colEl.style.setProperty('--col-color', col.color || COLUMN_BORDER_FALLBACK_COLOR) : (colEl.style.borderLeftColor = col.color || COLUMN_BORDER_FALLBACK_COLOR);
      colEl.innerHTML = buildColumnHeaderHtml(col, cards.length);

      var cardsContainer = colEl.querySelector('.column-cards');
      if (cards.length === 0) {
        cardsContainer.classList.add('is-empty');
        var emptyHint = document.createElement('div');
        emptyHint.className = 'column-empty-hint';
        emptyHint.textContent = getEmptyColumnHint(hasFilters);
        cardsContainer.appendChild(emptyHint);
      } else {
        cardsContainer.classList.remove('is-empty');
        cards.forEach(function (card) {
          if (card && card.columnId === columnId) {
            cardsContainer.appendChild(createCardElement(card));
          }
        });
      }

      bindColumnActions(colEl, col);
      setupColumnDropZone(colEl, columnId);
      wrap.appendChild(colEl);
    });

    updateSearchResultCount(totalMatches, hasFilters);
    if (boardArea) {
      if (hasFilters) boardArea.classList.add('is-filtered');
      else boardArea.classList.remove('is-filtered');
    }
  }

  /** Updates the search result count text next to the search field (e.g. "12 Karten" when filtering). */
  function updateSearchResultCount(totalMatches, hasFilters) {
    var el = getEl(DOM.searchResultCount);
    if (!el) return;
    if (!hasFilters) {
      el.textContent = '';
      el.setAttribute('aria-label', '');
      return;
    }
    var text = totalMatches === 1 ? '1 Karte' : totalMatches + ' Karten';
    el.textContent = text;
    el.setAttribute('aria-label', totalMatches + ' Treffer');
  }

  /** Full re-render: board title, board picker, priority counts, and columns. */
  function renderAll() {
    var activeBoard = getActiveBoard();
    var titleEl = getEl(DOM.boardTitle);
    if (titleEl) titleEl.textContent = activeBoard ? activeBoard.title : '';
    renderBoardPicker();
    updatePriorityFilterCounts();
    renderColumns();
  }

  // ─── Card modal (create/edit card form) ──────────────────────────────────────
  /** Shows or hides the card edit modal and updates aria-hidden. */
  function setModalVisible(visible) {
    var backdrop = getEl(DOM.modalBackdrop);
    if (!backdrop) return;
    if (visible) { backdrop.removeAttribute('hidden'); backdrop.setAttribute('aria-hidden', 'false'); }
    else { backdrop.setAttribute('hidden', ''); backdrop.setAttribute('aria-hidden', 'true'); }
  }

  /** Fills the card form with existing card data or empty values for a new card. */
  function populateCardForm(columnId, card) {
    var titleEl = getEl(DOM.modalTitle);
    if (!titleEl) return;
    titleEl.textContent = card ? 'Karte bearbeiten' : 'Neue Karte';
    var editId = getEl(DOM.editCardId);
    var editColId = getEl(DOM.editCardColumnId);
    var cardTitle = getEl(DOM.cardTitle);
    var cardDesc = getEl(DOM.cardDesc);
    var cardPriority = getEl(DOM.cardPriority);
    var cardDue = getEl(DOM.cardDue);
    var cardTags = getEl(DOM.cardTags);
    if (editId) editId.value = card ? card.id : '';
    if (editColId) editColId.value = card ? card.columnId : columnId;
    if (cardTitle) cardTitle.value = card ? card.title : '';
    if (cardDesc) cardDesc.value = card ? (card.description || '') : '';
    if (cardPriority) cardPriority.value = card ? (card.priority || PRIORITY_DEFAULT) : PRIORITY_DEFAULT;
    if (cardDue) cardDue.value = card && card.dueDate ? card.dueDate.slice(0, 10) : '';
    if (cardTags) cardTags.value = card && card.tags && card.tags.length ? card.tags.join(', ') : '';
    var deleteBtn = getEl(DOM.cardDeleteBtn);
    if (deleteBtn) {
      if (card) deleteBtn.classList.remove('is-hidden');
      else deleteBtn.classList.add('is-hidden');
    }
  }

  /** Opens the card modal for create (card === null) or edit; focuses title input for keyboard users. */
  function openCardModal(columnId, card) {
    populateCardForm(columnId, card);
    setModalVisible(true);
    var titleInput = getEl(DOM.cardTitle);
    if (titleInput) titleInput.focus();
  }

  /** Hides the card modal. */
  function closeCardModal() {
    setModalVisible(false);
  }

  /** Reads all fields from the card form and returns an object (tags parsed from comma-separated). */
  function getCardFormData() {
    var tagsStr = trimInput(getEl(DOM.cardTags).value);
    var tags = tagsStr ? tagsStr.split(',').map(function (s) { return trimInput(s); }).filter(Boolean) : [];
    return {
      cardId: getEl(DOM.editCardId).value,
      columnId: getEl(DOM.editCardColumnId).value,
      title: trimInput(getEl(DOM.cardTitle).value),
      description: trimInput(getEl(DOM.cardDesc).value),
      priority: getEl(DOM.cardPriority).value || PRIORITY_DEFAULT,
      dueDate: trimInput(getEl(DOM.cardDue).value) || null,
      tags: tags
    };
  }

  /** Saves the card from the modal: update existing or push new, then persist and re-render. */
  function saveCardFromModal() {
    var form = getCardFormData();
    if (!form.title) return;

    var now = new Date().toISOString();

    if (form.cardId) {
      var card = getCardById(form.cardId);
      if (card) {
        card.title = form.title;
        card.description = form.description;
        card.priority = form.priority;
        card.dueDate = form.dueDate;
        card.tags = form.tags;
        card.updatedAt = now;
      }
    } else {
      state.cards.push({
        id: generateId(),
        columnId: form.columnId,
        title: form.title,
        description: form.description,
        priority: form.priority,
        dueDate: form.dueDate,
        tags: form.tags,
        createdAt: now,
        updatedAt: now
      });
    }
    persistState();
    closeCardModal();
    renderAll();
  }

  /** Asks for confirmation and deletes the current card, then closes modal and re-renders. */
  function deleteCardFromModal() {
    var cardId = getEl(DOM.editCardId).value;
    if (!cardId) return;
    showConfirm({
      title: 'Karte löschen',
      message: 'Diese Karte wirklich unwiderruflich löschen?',
      confirmText: 'Löschen',
      danger: true,
      onConfirm: function () {
        state.cards = state.cards.filter(function (c) { return c.id !== cardId; });
        persistState();
        closeCardModal();
        renderAll();
      }
    });
  }

  // ─── Alert / Confirm / Prompt (shared dialog) ────────────────────────────────
  /** Shows or hides the shared alert/confirm/prompt backdrop. */
  function setAlertVisible(visible) {
    var backdrop = getEl(DOM.alertBackdrop);
    if (!backdrop) return;
    if (visible) { backdrop.removeAttribute('hidden'); backdrop.setAttribute('aria-hidden', 'false'); }
    else { backdrop.setAttribute('hidden', ''); backdrop.setAttribute('aria-hidden', 'true'); }
  }

  /** Hides the shared alert/confirm/prompt dialog. */
  function closeAlert() {
    setAlertVisible(false);
  }

  /** Sets title, message, buttons and confirm handler for the shared dialog (null-safe). */
  function configureAlertDialog(opts) {
    var titleEl = getEl(DOM.alertTitle);
    var msgEl = getEl(DOM.alertMessage);
    var inputEl = getEl(DOM.alertInput);
    var cancelBtn = getEl(DOM.alertCancelBtn);
    var confirmBtn = getEl(DOM.alertConfirmBtn);
    if (titleEl) titleEl.textContent = opts.title || 'Bestätigung';
    if (msgEl) { msgEl.textContent = opts.message || ''; msgEl.style.display = ''; }
    if (inputEl) inputEl.setAttribute('hidden', '');
    if (cancelBtn) { cancelBtn.textContent = opts.cancelText || 'Abbrechen'; cancelBtn.style.display = ''; cancelBtn.onclick = closeAlert; }
    if (confirmBtn) {
      confirmBtn.textContent = opts.confirmText || 'OK';
      confirmBtn.classList.toggle('alert-btn-danger', !!opts.danger);
      confirmBtn.onclick = function () {
        closeAlert();
        (opts.onConfirm || function () {})();
      };
    }
  }

  /** Shows a confirmation dialog; on confirm calls opts.onConfirm(). */
  function showConfirm(opts) {
    configureAlertDialog(opts);
    setAlertVisible(true);
    var confirmBtn = getEl(DOM.alertConfirmBtn);
    if (confirmBtn) confirmBtn.focus();
  }

  /** Sanitizes prompt default value: trim and enforce max length (safe for storage/display). */
  function sanitizePromptValue(val) {
    var s = trimInput(val);
    return s.length > PROMPT_INPUT_MAX_LENGTH ? s.slice(0, PROMPT_INPUT_MAX_LENGTH) : s;
  }

  /** Shows a prompt with input; onSubmit(value) is called with the trimmed value or null on cancel. */
  function showPrompt(opts) {
    var inputEl = getEl(DOM.alertInput);
    var msgEl = getEl(DOM.alertMessage);
    var titleEl = getEl(DOM.alertTitle);
    var cancelBtn = getEl(DOM.alertCancelBtn);
    var confirmBtn = getEl(DOM.alertConfirmBtn);
    var onSubmit = opts.onSubmit || function () {};

    if (msgEl) msgEl.style.display = 'none';
    if (inputEl) {
      inputEl.removeAttribute('hidden');
      inputEl.value = sanitizePromptValue(opts.defaultValue || '');
      inputEl.placeholder = opts.placeholder || '';
    }
    if (titleEl) titleEl.textContent = opts.title || 'Eingabe';
    if (cancelBtn) cancelBtn.textContent = opts.cancelText || 'Abbrechen';
    if (confirmBtn) {
      confirmBtn.textContent = opts.submitText || 'OK';
      confirmBtn.classList.remove('alert-btn-danger');
    }
    if (cancelBtn) cancelBtn.style.display = '';

    function submit(val) {
      closeAlert();
      onSubmit(val);
    }
    if (confirmBtn) confirmBtn.onclick = function () {
      submit(inputEl ? sanitizePromptValue(inputEl.value) : '');
    };
    if (cancelBtn) cancelBtn.onclick = function () { submit(null); };
    if (inputEl) {
      inputEl.onkeydown = function (e) {
        var key = e.keyCode || e.which;
        if (e.key === 'Enter' || key === KEY_ENTER) submit(sanitizePromptValue(inputEl.value));
        if (e.key === 'Escape' || key === KEY_ESC) submit(null);
      };
    }

    setAlertVisible(true);
    if (inputEl) { inputEl.focus(); inputEl.select(); }
  }

  // ─── Event binding (initial setup, runs once) ───────────────────────────────
  /** Toggle light/dark theme on button click. */
  function initThemeToggle() {
    var el = getEl(DOM.themeToggle);
    if (el) el.addEventListener('click', toggleTheme);
  }

  /** Open/close board picker dropdown and focus new-board input when opening. */
  function initBoardPickerToggle() {
    var btn = getEl(DOM.boardPickerBtn);
    if (!btn) return;
    btn.addEventListener('click', function () {
      var dropdown = getEl(DOM.boardPickerDropdown);
      if (!dropdown) return;
      var isOpen = !dropdown.hasAttribute('hidden');
      if (isOpen) closeBoardPickerDropdown();
      else {
        // open: show dropdown, focus new-board input
        dropdown.removeAttribute('hidden');
        btn.setAttribute('aria-expanded', 'true');
        var input = getEl(DOM.newBoardName);
        if (input) { input.value = ''; input.focus(); }
      }
    });
  }

  /** Add new board with default columns and switch to it. */
  function initAddBoard() {
    var addBtn = getEl(DOM.addBoardBtn);
    var nameInput = getEl(DOM.newBoardName);
    if (!addBtn || !nameInput) return;
    addBtn.addEventListener('click', function () {
      var title = trimInput(nameInput.value);
      if (!title) return;
      var boardId = generateId();
      var now = new Date().toISOString();
      state.boards.push({ id: boardId, title: title, createdAt: now, updatedAt: now });
      state.activeBoardId = boardId;
      // Add default columns for the new board
      DEFAULT_COLUMNS.forEach(function (col) {
        state.columns.push({
          id: generateId(),
          boardId: boardId,
          title: col.title,
          order: col.order,
          color: col.color
        });
      });
      persistState();
      closeBoardPickerDropdown();
      nameInput.value = '';
      renderAll();
    });
    nameInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || (e.keyCode || e.which) === KEY_ENTER) addBtn.click();
    });
  }

  /** Add new column via prompt; new column is appended to the active board. */
  function initAddColumn() {
    var addColBtn = getEl(DOM.addColumnBtn);
    if (!addColBtn) return;
    addColBtn.addEventListener('click', function () {
      var boardId = state.activeBoardId;
      if (!boardId) return;
      showPrompt({
        title: 'Neue Spalte',
        defaultValue: DEFAULT_NEW_COLUMN_TITLE,
        placeholder: 'Name der Spalte',
        onSubmit: function (title) {
          var trimmed = trimInput(title);
          if (!trimmed) return;
          var columns = getColumnsForBoard(boardId);
          var maxOrder = -1;
          for (var i = 0; i < columns.length; i++) {
            if (columns[i].order > maxOrder) maxOrder = columns[i].order; // append at end
          }
          state.columns.push({
            id: generateId(),
            boardId: boardId,
            title: trimmed,
            order: maxOrder + 1,
            color: DEFAULT_COLUMN_COLOR
          });
          persistState();
          renderAll();
        }
      });
    });
  }

  /** Search and priority filter trigger column re-render on every change (immediate feedback). */
  function initFilters() {
    var searchEl = getEl(DOM.searchInput);
    var priorityEl = getEl(DOM.priorityFilter);
    if (searchEl) {
      searchEl.addEventListener('input', renderColumns);
      searchEl.addEventListener('search', renderColumns);
    }
    if (priorityEl) {
      priorityEl.addEventListener('change', renderColumns);
      priorityEl.addEventListener('input', renderColumns);
    }
  }

  /** Modal and alert: backdrop click to close, button handlers. */
  function initModalEvents() {
    var modalBackdrop = getEl(DOM.modalBackdrop);
    var alertBackdrop = getEl(DOM.alertBackdrop);
    if (modalBackdrop) modalBackdrop.addEventListener('click', function (e) {
      if (e.target === e.currentTarget) closeCardModal();
    });
    if (alertBackdrop) alertBackdrop.addEventListener('click', function (e) {
      if (e.target === e.currentTarget) closeAlert();
    });
    var modalClose = getEl(DOM.modalClose);
    if (modalClose) modalClose.addEventListener('click', closeCardModal);
    var modalCancelBtn = getEl(DOM.modalCancelBtn);
    if (modalCancelBtn) modalCancelBtn.addEventListener('click', closeCardModal);
    var cardSaveBtn = getEl(DOM.cardSaveBtn);
    if (cardSaveBtn) cardSaveBtn.addEventListener('click', saveCardFromModal);
    var cardDeleteBtn = getEl(DOM.cardDeleteBtn);
    if (cardDeleteBtn) cardDeleteBtn.addEventListener('click', deleteCardFromModal);
  }

  /** Global keyboard: Escape to close modals/dropdown, Ctrl+Enter to save card. */
  function initKeyboard() {
    document.addEventListener('keydown', function (e) {
      var key = e.keyCode || e.which;
      var alertBackdrop = getEl(DOM.alertBackdrop);
      var modalBackdrop = getEl(DOM.modalBackdrop);
      if (e.key === 'Escape' || key === KEY_ESC) {
        if (alertBackdrop && !alertBackdrop.hasAttribute('hidden')) closeAlert();
        else if (modalBackdrop && !modalBackdrop.hasAttribute('hidden')) closeCardModal();
        else closeBoardPickerDropdown();
      }
      if ((e.key === 'Enter' || key === KEY_ENTER) && e.ctrlKey && modalBackdrop && !modalBackdrop.hasAttribute('hidden')) {
        e.preventDefault();
        var saveBtn = getEl(DOM.cardSaveBtn);
        if (saveBtn) saveBtn.click();
      }
    });
  }

  /** Close board picker when clicking outside it. */
  function initClickOutsideBoardPicker() {
    document.addEventListener('click', function (e) {
      var wrap = document.querySelector('.board-picker-wrap');
      if (wrap && !wrap.contains(e.target)) closeBoardPickerDropdown();
    });
  }

  /** Registers all event listeners (theme, board picker, filters, modal, keyboard). */
  function initEvents() {
    initThemeToggle();
    initBoardPickerToggle();
    initAddBoard();
    initAddColumn();
    initFilters();
    initModalEvents();
    initKeyboard();
    initClickOutsideBoardPicker();
  }

  // ─── Init ────────────────────────────────────────────────────────────────────
  initEvents();
  renderAll();
})();
