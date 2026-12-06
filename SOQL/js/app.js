/* ==========================================================================
   SOQL Visual Mastery — Shared App Shell, Navigation, Database Drawer,
   Global Search (Ctrl+K), Theme Switcher, Progress Tracker & Copy Helpers
   ========================================================================== */

(function () {
  'use strict';

  var STORAGE_THEME = 'soql_mastery_theme';
  var STORAGE_DONE = 'soql_mastery_completed';

  function getCompletedSet() {
    try {
      var raw = localStorage.getItem(STORAGE_DONE);
      return new Set(raw ? JSON.parse(raw) : []);
    } catch (e) {
      return new Set();
    }
  }

  function saveCompletedSet(set) {
    try {
      localStorage.setItem(STORAGE_DONE, JSON.stringify(Array.from(set)));
    } catch (e) { /* ignore storage errors */ }
  }

  function applySavedTheme() {
    var saved = null;
    try { saved = localStorage.getItem(STORAGE_THEME); } catch (e) { /* ignore */ }
    if (saved === 'dark' || saved === 'light') {
      document.documentElement.setAttribute('data-theme', saved);
    } else {
      document.documentElement.setAttribute('data-theme', 'light');
    }
  }

  function toggleTheme() {
    var curr = document.documentElement.getAttribute('data-theme') || 'light';
    var next = curr === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(STORAGE_THEME, next); } catch (e) { /* ignore */ }
    var btn = document.getElementById('theme-toggle-btn');
    if (btn) {
      btn.innerHTML = next === 'dark'
        ? '<span aria-hidden="true">&#9728;</span><span class="btn-text-hide-sm">Light</span>'
        : '<span aria-hidden="true">&#9790;</span><span class="btn-text-hide-sm">Dark</span>';
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getCurrentFile() {
    var attr = document.body.getAttribute('data-page');
    if (attr) return attr;
    var path = window.location.pathname.split('/').pop();
    return path || 'index.html';
  }

  function renderAppShell() {
    var meta = window.SOQLSiteMeta;
    if (!meta) return;

    var currentFile = getCurrentFile();
    var nav = meta.nav;
    var completed = getCompletedSet();
    var currentIdx = -1;
    var currentItem = nav[0];

    for (var i = 0; i < nav.length; i++) {
      if (nav[i].file === currentFile) {
        currentIdx = i;
        currentItem = nav[i];
        break;
      }
    }

    // Extract existing main content
    var mainEl = document.querySelector('main.page-content');
    if (!mainEl) return;

    // Collect in-page headings for mini-TOC
    var headings = Array.prototype.slice.call(mainEl.querySelectorAll('h2[id]'));

    // Build Sidebar HTML
    var navHtml = '';
    var lastGroup = '';
    var trackableCount = 0;
    var doneCount = 0;

    for (var n = 0; n < nav.length; n++) {
      var item = nav[n];
      var isChapter = /^\d{2}$/.test(item.num) && item.num !== '00';
      if (isChapter) {
        trackableCount++;
        if (completed.has(item.file)) doneCount++;
      }

      if (item.group !== lastGroup) {
        navHtml += '<div class="nav-group-label">' + escapeHtml(item.group) + '</div>';
        lastGroup = item.group;
      }

      var isActive = item.file === currentFile;
      var isDone = completed.has(item.file);
      navHtml += '<a class="nav-item' + (isActive ? ' active' : '') + (isDone ? ' completed' : '') + '" href="' + item.file + '">'
        + '<span class="nav-num">' + escapeHtml(item.num) + '</span>'
        + '<span class="nav-label">' + escapeHtml(item.short) + '</span>'
        + '<span class="nav-done-dot" title="Completed">&#10003;</span>'
        + '</a>';

      if (isActive && headings.length > 0) {
        navHtml += '<div class="sidebar-toc">';
        for (var h = 0; h < headings.length; h++) {
          var hText = headings[h].textContent.replace(/^\d+\.\s*/, '').trim();
          navHtml += '<a href="#' + escapeHtml(headings[h].id) + '">' + escapeHtml(hText) + '</a>';
        }
        navHtml += '</div>';
      }
    }

    var pct = trackableCount ? Math.round((doneCount / trackableCount) * 100) : 0;
    var isDark = (document.documentElement.getAttribute('data-theme') || 'light') === 'dark';

    // Build wrapper shell
    var shell = document.createElement('div');
    shell.className = 'app-shell';

    var sidebar = document.createElement('aside');
    sidebar.className = 'sidebar';
    sidebar.id = 'app-sidebar';
    sidebar.setAttribute('aria-label', 'Course navigation');
    sidebar.innerHTML = ''
      + '<div class="sidebar-header">'
      + '  <a class="brand-link" href="index.html">'
      + '    <span class="brand-logo">SOQL</span>'
      + '    <span><span class="brand-title">SOQL Visual Mastery</span><span class="brand-sub">Zero to Architect Guide</span></span>'
      + '  </a>'
      + '  <button type="button" class="sidebar-close-btn" id="sidebar-close-btn" aria-label="Close navigation">&times;</button>'
      + '</div>'
      + '<div class="sidebar-progress">'
      + '  <div class="sidebar-progress-top"><span>Chapters Completed</span><span id="progress-label">' + doneCount + ' / ' + trackableCount + ' (' + pct + '%)</span></div>'
      + '  <div class="progress-track"><div class="progress-fill" id="progress-fill" style="width:' + pct + '%"></div></div>'
      + '</div>'
      + '<nav class="sidebar-nav">' + navHtml + '</nav>';

    var mainArea = document.createElement('div');
    mainArea.className = 'main-area';

    var topbar = document.createElement('header');
    topbar.className = 'topbar';
    topbar.innerHTML = ''
      + '<div class="topbar-left">'
      + '  <button type="button" class="menu-toggle-btn" id="menu-toggle-btn" aria-label="Open menu">&#9776;</button>'
      + '  <div class="breadcrumb">SOQL Visual Mastery &rsaquo; <strong>' + escapeHtml(currentItem.title) + '</strong></div>'
      + '</div>'
      + '<div class="topbar-actions">'
      + '  <button type="button" class="topbar-btn" id="open-search-btn" title="Search entire site (Ctrl+K)">'
      + '    <span aria-hidden="true">&#128269;</span><span class="btn-text-hide-sm">Search</span><span class="kbd-hint">Ctrl+K</span>'
      + '  </button>'
      + '  <button type="button" class="topbar-btn db-btn" id="open-db-btn" title="Inspect all sample tables &amp; records">'
      + '    <span aria-hidden="true">&#128451;</span><span class="btn-text-hide-sm">Sample DB</span>'
      + '  </button>'
      + '  <button type="button" class="topbar-btn" id="theme-toggle-btn" title="Toggle light or dark theme">'
      + (isDark
        ? '<span aria-hidden="true">&#9728;</span><span class="btn-text-hide-sm">Light</span>'
        : '<span aria-hidden="true">&#9790;</span><span class="btn-text-hide-sm">Dark</span>')
      + '  </button>'
      + '</div>';

    // Build Bottom Chapter Footer (completion + prev/next)
    var footer = document.createElement('footer');
    footer.className = 'chapter-footer';
    var isCurrentChapter = /^\d{2}$/.test(currentItem.num) && currentItem.num !== '00';
    var prevItem = currentIdx > 0 ? nav[currentIdx - 1] : null;
    var nextItem = currentIdx >= 0 && currentIdx < nav.length - 1 ? nav[currentIdx + 1] : null;

    var footerHtml = '';
    if (isCurrentChapter) {
      var alreadyDone = completed.has(currentFile);
      footerHtml += '<div class="complete-bar">'
        + '<div><strong>Finished ' + escapeHtml(currentItem.short) + '?</strong><div style="font-size:0.84rem;color:var(--text-muted)">Mark this chapter complete to track your learning progress in the sidebar.</div></div>'
        + '<button type="button" class="complete-btn' + (alreadyDone ? ' is-done' : '') + '" id="mark-complete-btn">'
        + (alreadyDone ? '&#10003; Chapter Completed' : 'Mark Chapter Complete')
        + '</button></div>';
    }
    footerHtml += '<div class="pager-grid">';
    if (prevItem) {
      footerHtml += '<a class="pager-card prev" href="' + prevItem.file + '">'
        + '<span class="pager-dir">&larr; Previous</span>'
        + '<span class="pager-title">' + escapeHtml(prevItem.title) + '</span></a>';
    } else {
      footerHtml += '<div></div>';
    }
    if (nextItem) {
      footerHtml += '<a class="pager-card next" href="' + nextItem.file + '">'
        + '<span class="pager-dir">Next &rarr;</span>'
        + '<span class="pager-title">' + escapeHtml(nextItem.title) + '</span></a>';
    }
    footerHtml += '</div>';
    footer.innerHTML = footerHtml;

    // Move mainEl into shell
    mainEl.parentNode.insertBefore(shell, mainEl);
    mainEl.appendChild(footer);
    mainArea.appendChild(topbar);
    mainArea.appendChild(mainEl);
    shell.appendChild(sidebar);
    shell.appendChild(mainArea);

    // Append Drawer & Search Modal to body
    buildDatabaseDrawer();
    buildSearchModal();

    // Wire events
    bindShellEvents(currentFile, trackableCount);
    wireQueryBoxes();
  }

  /* ---------------- Sample Database Drawer ---------------- */
  function buildDatabaseDrawer() {
    var backdrop = document.createElement('div');
    backdrop.className = 'drawer-backdrop';
    backdrop.id = 'db-backdrop';

    var drawer = document.createElement('aside');
    drawer.className = 'db-drawer';
    drawer.id = 'db-drawer';
    drawer.setAttribute('aria-label', 'NovaTech CRM Sample Database Inspector');

    var db = window.NovaTechDB;
    var objNames = db ? Object.keys(db.objects) : [];
    var tabsHtml = '';
    for (var i = 0; i < objNames.length; i++) {
      tabsHtml += '<button type="button" class="db-tab-btn' + (i === 0 ? ' active' : '') + '" data-obj="' + objNames[i] + '">'
        + escapeHtml(objNames[i]) + ' (' + db.objects[objNames[i]].records.length + ')</button>';
    }

    drawer.innerHTML = ''
      + '<div class="db-drawer-head">'
      + '  <div>'
      + '    <h3 style="margin:0;font-size:1.05rem;">NovaTech CRM — Live Sample Database</h3>'
      + '    <div style="font-size:0.78rem;color:var(--text-muted)">Every example on this site queries these exact tables. Reference TODAY = <code>' + (db ? db.referenceDate : '2026-06-15') + '</code></div>'
      + '  </div>'
      + '  <button type="button" class="topbar-btn" id="close-db-btn" aria-label="Close database drawer">&times; Close</button>'
      + '</div>'
      + '<div class="db-drawer-tabs" id="db-drawer-tabs">' + tabsHtml + '</div>'
      + '<div class="db-drawer-body" id="db-drawer-body"></div>';

    document.body.appendChild(backdrop);
    document.body.appendChild(drawer);

    if (objNames.length > 0) {
      renderDrawerObject(objNames[0]);
    }
  }

  function renderDrawerObject(objName) {
    var db = window.NovaTechDB;
    var body = document.getElementById('db-drawer-body');
    if (!db || !body) return;
    var obj = db.objects[objName];
    if (!obj) return;

    var relInfo = [];
    var pKeys = Object.keys(obj.parentRelationships || {});
    for (var p = 0; p < pKeys.length; p++) {
      var pr = obj.parentRelationships[pKeys[p]];
      relInfo.push('<span class="tok tok-rel">' + escapeHtml(pKeys[p]) + '.*</span> via <code>' + escapeHtml(pr.field) + '</code> &rarr; <span class="tok tok-obj">' + escapeHtml(Array.isArray(pr.target) ? pr.target.join(' | ') : pr.target) + '</span>');
    }
    var cKeys = Object.keys(obj.childRelationships || {});
    for (var c = 0; c < cKeys.length; c++) {
      var cr = obj.childRelationships[cKeys[c]];
      relInfo.push('Child Subquery: <span class="tok tok-rel">(SELECT ... FROM ' + escapeHtml(cKeys[c]) + ')</span> &rarr; <span class="tok tok-obj">' + escapeHtml(cr.childObject) + '</span>');
    }

    var cols = obj.fields.map(function (f) { return f.name; });
    var thHtml = cols.map(function (col) { return '<th>' + escapeHtml(col) + '</th>'; }).join('');
    var trHtml = '';

    for (var r = 0; r < obj.records.length; r++) {
      var rec = obj.records[r];
      var rowCls = rec.IsDeleted ? ' class="row-fail"' : '';
      trHtml += '<tr' + rowCls + '>';
      for (var k = 0; k < cols.length; k++) {
        var val = rec[cols[k]];
        if (val === null || val === undefined) {
          trHtml += '<td><span class="badge-null">NULL</span></td>';
        } else if (cols[k] === 'Id') {
          trHtml += '<td><span class="badge-pk">' + escapeHtml(val) + '</span></td>';
        } else if (/Id$/.test(cols[k]) || (/__c$/.test(cols[k]) && typeof val === 'string' && /^(001|003|005|006|a01)/.test(val))) {
          trHtml += '<td><span class="badge-fk">' + escapeHtml(val) + '</span></td>';
        } else if (typeof val === 'boolean') {
          trHtml += '<td><code>' + String(val) + '</code></td>';
        } else {
          trHtml += '<td>' + escapeHtml(val) + '</td>';
        }
      }
      trHtml += '</tr>';
    }

    var schemaHtml = obj.fields.map(function (f) {
      return '<tr><td><code>' + escapeHtml(f.name) + '</code></td><td><span class="tag-chip">' + escapeHtml(f.type) + '</span></td><td class="wrap-cell">' + escapeHtml(f.desc) + '</td></tr>';
    }).join('');

    body.innerHTML = ''
      + '<div style="margin-bottom:0.9rem;">'
      + '  <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.35rem;">'
      + '    <span class="tok tok-obj">' + escapeHtml(obj.apiName) + '</span>'
      + '    <span class="tag-chip">ID Prefix: ' + escapeHtml(obj.idPrefix) + '</span>'
      + '    <span class="tag-chip">' + (obj.isCustom ? 'Custom Object (__c)' : 'Standard Object') + '</span>'
      + '  </div>'
      + '  <p style="font-size:0.86rem;margin-bottom:0.5rem;">' + escapeHtml(obj.description) + '</p>'
      + (relInfo.length ? '<div style="font-size:0.8rem;display:flex;flex-direction:column;gap:0.3rem;margin-top:0.5rem;">' + relInfo.map(function (x) { return '<div>' + x + '</div>'; }).join('') + '</div>' : '')
      + '</div>'
      + '<h4 style="font-size:0.86rem;text-transform:uppercase;letter-spacing:0.05em;color:var(--text-muted);margin:0.85rem 0 0.45rem;">Sample Records (Red/Dimmed = Soft-Deleted Recycle Bin)</h4>'
      + '<div class="io-panel" style="margin-bottom:1.25rem;"><div class="table-wrap"><table class="data-table"><thead><tr>' + thHtml + '</tr></thead><tbody>' + trHtml + '</tbody></table></div></div>'
      + '<h4 style="font-size:0.86rem;text-transform:uppercase;letter-spacing:0.05em;color:var(--text-muted);margin:0.85rem 0 0.45rem;">Field Dictionary</h4>'
      + '<div class="io-panel"><div class="table-wrap"><table class="data-table"><thead><tr><th>API Name</th><th>Data Type</th><th>Plain-English Meaning</th></tr></thead><tbody>' + schemaHtml + '</tbody></table></div></div>';
  }

  /* ---------------- Global Search Modal ---------------- */
  function buildSearchModal() {
    var backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.id = 'search-backdrop';

    var modal = document.createElement('div');
    modal.className = 'search-modal';
    modal.id = 'search-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-label', 'Search SOQL Visual Mastery');
    modal.innerHTML = ''
      + '<div class="search-input-wrap">'
      + '  <span aria-hidden="true" style="font-size:1.1rem;">&#128269;</span>'
      + '  <input type="text" class="search-input" id="global-search-input" placeholder="Search any SOQL clause, operator, function, date literal, or concept... (e.g. LIKE, NULL, GROUP BY, TYPEOF)" autocomplete="off">'
      + '  <button type="button" class="topbar-btn" id="close-search-btn" style="height:28px;padding:0 0.55rem;font-size:0.75rem;">Esc</button>'
      + '</div>'
      + '<div class="search-results" id="global-search-results"></div>';

    document.body.appendChild(backdrop);
    document.body.appendChild(modal);
    renderSearchResults('');
  }

  function renderSearchResults(query) {
    var container = document.getElementById('global-search-results');
    if (!container || !window.SOQLSiteMeta) return;
    var q = (query || '').trim().toLowerCase();
    var idx = window.SOQLSiteMeta.searchIndex;
    var matches = [];

    for (var i = 0; i < idx.length; i++) {
      var item = idx[i];
      if (!q || item.title.toLowerCase().indexOf(q) !== -1 || item.desc.toLowerCase().indexOf(q) !== -1 || item.cat.toLowerCase().indexOf(q) !== -1) {
        matches.push(item);
      }
    }

    if (matches.length === 0) {
      container.innerHTML = '<div style="padding:1.5rem;text-align:center;color:var(--text-muted);font-size:0.9rem;">No matching topics found for "' + escapeHtml(query) + '". Try searching <code>WHERE</code>, <code>LIKE</code>, <code>NULL</code>, <code>COUNT</code>, <code>TYPEOF</code>, or <code>Apex</code>.</div>';
      return;
    }

    var html = '';
    var cap = Math.min(matches.length, 24);
    for (var m = 0; m < cap; m++) {
      var res = matches[m];
      html += '<a class="search-result-item" href="' + res.url + '">'
        + '<div class="search-res-top"><span class="search-res-title">' + escapeHtml(res.title) + '</span><span class="search-res-cat">' + escapeHtml(res.cat) + '</span></div>'
        + '<div class="search-res-desc">' + escapeHtml(res.desc) + '</div>'
        + '</a>';
    }
    container.innerHTML = html;
  }

  /* ---------------- Event Binding ---------------- */
  function bindShellEvents(currentFile, trackableCount) {
    var sidebar = document.getElementById('app-sidebar');
    var menuBtn = document.getElementById('menu-toggle-btn');
    var closeSideBtn = document.getElementById('sidebar-close-btn');
    var themeBtn = document.getElementById('theme-toggle-btn');

    if (menuBtn && sidebar) {
      menuBtn.addEventListener('click', function () { sidebar.classList.toggle('open'); });
    }
    if (closeSideBtn && sidebar) {
      closeSideBtn.addEventListener('click', function () { sidebar.classList.remove('open'); });
    }
    if (themeBtn) {
      themeBtn.addEventListener('click', toggleTheme);
    }

    // DB Drawer open/close
    var dbBtn = document.getElementById('open-db-btn');
    var dbDrawer = document.getElementById('db-drawer');
    var dbBackdrop = document.getElementById('db-backdrop');
    var closeDbBtn = document.getElementById('close-db-btn');

    function openDb() {
      dbDrawer.classList.add('open');
      dbBackdrop.classList.add('open');
    }
    function closeDb() {
      dbDrawer.classList.remove('open');
      dbBackdrop.classList.remove('open');
    }
    if (dbBtn) dbBtn.addEventListener('click', openDb);
    if (closeDbBtn) closeDbBtn.addEventListener('click', closeDb);
    if (dbBackdrop) dbBackdrop.addEventListener('click', closeDb);

    // Also allow any inline button with [data-open-db] to open drawer at a specific object
    document.addEventListener('click', function (e) {
      var trigger = e.target.closest('[data-open-db]');
      if (!trigger) return;
      var targetObj = trigger.getAttribute('data-open-db');
      openDb();
      if (targetObj && window.NovaTechDB && window.NovaTechDB.objects[targetObj]) {
        selectDbTab(targetObj);
      }
    });

    function selectDbTab(objName) {
      var tabs = document.querySelectorAll('#db-drawer-tabs .db-tab-btn');
      for (var i = 0; i < tabs.length; i++) {
        tabs[i].classList.toggle('active', tabs[i].getAttribute('data-obj') === objName);
      }
      renderDrawerObject(objName);
    }

    var tabWrap = document.getElementById('db-drawer-tabs');
    if (tabWrap) {
      tabWrap.addEventListener('click', function (e) {
        var btn = e.target.closest('.db-tab-btn');
        if (!btn) return;
        selectDbTab(btn.getAttribute('data-obj'));
      });
    }

    // Search modal open/close
    var searchBtn = document.getElementById('open-search-btn');
    var searchModal = document.getElementById('search-modal');
    var searchBackdrop = document.getElementById('search-backdrop');
    var closeSearchBtn = document.getElementById('close-search-btn');
    var searchInput = document.getElementById('global-search-input');

    function openSearch() {
      searchModal.classList.add('open');
      searchBackdrop.classList.add('open');
      setTimeout(function () { searchInput.focus(); searchInput.select(); }, 40);
    }
    function closeSearch() {
      searchModal.classList.remove('open');
      searchBackdrop.classList.remove('open');
    }

    if (searchBtn) searchBtn.addEventListener('click', openSearch);
    if (closeSearchBtn) closeSearchBtn.addEventListener('click', closeSearch);
    if (searchBackdrop) searchBackdrop.addEventListener('click', closeSearch);
    if (searchInput) {
      searchInput.addEventListener('input', function () { renderSearchResults(searchInput.value); });
    }

    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openSearch();
      } else if (e.key === 'Escape') {
        closeSearch();
        closeDb();
        if (sidebar) sidebar.classList.remove('open');
      }
    });

    // Mark Chapter Complete button
    var completeBtn = document.getElementById('mark-complete-btn');
    if (completeBtn) {
      completeBtn.addEventListener('click', function () {
        var set = getCompletedSet();
        if (set.has(currentFile)) {
          set.delete(currentFile);
          completeBtn.classList.remove('is-done');
          completeBtn.innerHTML = 'Mark Chapter Complete';
        } else {
          set.add(currentFile);
          completeBtn.classList.add('is-done');
          completeBtn.innerHTML = '&#10003; Chapter Completed';
        }
        saveCompletedSet(set);

        // Update sidebar dot and progress bar
        var activeNav = document.querySelector('.sidebar-nav .nav-item.active');
        if (activeNav) activeNav.classList.toggle('completed', set.has(currentFile));
        var doneCount = 0;
        var nav = window.SOQLSiteMeta.nav;
        for (var i = 0; i < nav.length; i++) {
          if (/^\d{2}$/.test(nav[i].num) && nav[i].num !== '00' && set.has(nav[i].file)) doneCount++;
        }
        var pct = trackableCount ? Math.round((doneCount / trackableCount) * 100) : 0;
        var pLabel = document.getElementById('progress-label');
        var pFill = document.getElementById('progress-fill');
        if (pLabel) pLabel.textContent = doneCount + ' / ' + trackableCount + ' (' + pct + '%)';
        if (pFill) pFill.style.width = pct + '%';
      });
    }
  }

  /* ---------------- Query Box Copy & Try-in-Playground Wiring ---------------- */
  function wireQueryBoxes() {
    var boxes = document.querySelectorAll('.query-box');
    for (var i = 0; i < boxes.length; i++) {
      (function (box) {
        var pre = box.querySelector('.query-pre');
        var actions = box.querySelector('.query-box-actions');
        if (!pre || !actions) return;

        var rawText = (box.getAttribute('data-query') || pre.textContent || '').trim();
        var allowPlayground = box.getAttribute('data-playground') !== 'false';

        // Avoid duplicate wiring
        if (actions.getAttribute('data-wired') === 'true') return;
        actions.setAttribute('data-wired', 'true');

        if (allowPlayground && /^SELECT\b/i.test(rawText)) {
          var playLink = document.createElement('a');
          playLink.className = 'q-btn';
          playLink.href = '10-playground.html?q=' + encodeURIComponent(rawText);
          playLink.textContent = 'Run Live';
          playLink.title = 'Open this query in the Interactive Visual Playground';
          actions.appendChild(playLink);
        }

        var copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'q-btn';
        copyBtn.textContent = 'Copy';
        copyBtn.addEventListener('click', function () {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(rawText).then(function () {
              copyBtn.textContent = 'Copied!';
              setTimeout(function () { copyBtn.textContent = 'Copy'; }, 1400);
            });
          } else {
            var ta = document.createElement('textarea');
            ta.value = rawText;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            copyBtn.textContent = 'Copied!';
            setTimeout(function () { copyBtn.textContent = 'Copy'; }, 1400);
          }
        });
        actions.appendChild(copyBtn);

        // Automatically add an expandable "Every Word Explained" breakdown for every query box
        // that doesn't already have a hand-written .word-breakdown directly following it!
        var nextSib = box.nextElementSibling;
        var hasManualBreakdown = nextSib && nextSib.classList && nextSib.classList.contains('word-breakdown');
        var insideCompactPanel = box.closest('.io-panel') !== null;
        if (!hasManualBreakdown && !insideCompactPanel && window.SOQLEngine && window.SOQLEngine.explainAnyQuery && rawText && !/^SELECT\s+\*/i.test(rawText)) {
          var explained = window.SOQLEngine.explainAnyQuery(rawText);
          if (explained && explained.length > 0) {
            // Deduplicate identical repeated tokens (like commas) to keep every card crisp and readable
            var uniqueItems = [];
            var seenKey = new Set();
            for (var t = 0; t < explained.length; t++) {
              var k = explained[t].raw + '|' + explained[t].role;
              if (seenKey.has(k)) continue;
              seenKey.add(k);
              uniqueItems.push(explained[t]);
            }

            var details = document.createElement('details');
            details.className = 'word-breakdown auto-word-breakdown';
            details.open = true;
            var summary = document.createElement('summary');
            summary.className = 'word-breakdown-title';
            summary.style.cursor = 'pointer';
            summary.style.marginBottom = '0.55rem';
            summary.textContent = 'Every Word & Symbol Explained (' + uniqueItems.length + ' parts — click to toggle)';
            details.appendChild(summary);

            var list = document.createElement('div');
            list.className = 'word-list';
            list.innerHTML = uniqueItems.map(function (it) {
              return '<div class="word-item"><div class="word-item-top"><span class="tok ' + escapeHtml(it.cls) + '">' + escapeHtml(it.raw) + '</span><span class="word-role">' + escapeHtml(it.role) + '</span></div><div class="word-meaning">' + escapeHtml(it.meaning) + '</div></div>';
            }).join('');
            details.appendChild(list);
            box.parentNode.insertBefore(details, box.nextSibling);
          }
        }
      })(boxes[i]);
    }
  }

  applySavedTheme();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderAppShell);
  } else {
    renderAppShell();
  }
})();
