/* ==========================================================================
   SOQL Visual Mastery — Client-Side SOQL Parser, Evaluator & Visual Tracer
   Executes real SOQL queries against NovaTechDB and produces:
   - Word-by-word token explanations
   - Step-by-step execution trace (FROM -> WHERE -> GROUP BY -> HAVING ->
     SELECT/Relationships -> ORDER BY -> LIMIT/OFFSET)
   - Final output rows (including nested child subqueries and aggregates)
   ========================================================================== */

(function (global) {
  'use strict';

  var DB = global.NovaTechDB || (typeof require === 'function' ? require('./database.js') : null);

  var KEYWORDS = new Set([
    'SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'IN', 'LIKE',
    'INCLUDES', 'EXCLUDES', 'ORDER', 'BY', 'ASC', 'DESC', 'NULLS',
    'FIRST', 'LAST', 'LIMIT', 'OFFSET', 'GROUP', 'HAVING', 'ROLLUP',
    'CUBE', 'FOR', 'VIEW', 'REFERENCE', 'UPDATE', 'ALL', 'ROWS',
    'WITH', 'SECURITY_ENFORCED', 'USER_MODE', 'SYSTEM_MODE', 'USING',
    'SCOPE', 'TYPEOF', 'WHEN', 'THEN', 'ELSE', 'END', 'TRUE', 'FALSE', 'NULL'
  ]);

  var FUNCTIONS = new Set([
    'COUNT', 'COUNT_DISTINCT', 'SUM', 'AVG', 'MIN', 'MAX',
    'CALENDAR_YEAR', 'CALENDAR_MONTH', 'CALENDAR_QUARTER', 'DAY_IN_MONTH',
    'DAY_IN_WEEK', 'DAY_ONLY', 'HOUR_IN_DAY', 'FISCAL_YEAR', 'FISCAL_QUARTER',
    'FORMAT', 'TOLABEL', 'CONVERTCURRENCY', 'GROUPING', 'FIELDS', 'DISTANCE', 'GEOLOCATION'
  ]);

  var DATE_LITERAL_PATTERNS = [
    /^YESTERDAY$/i, /^TODAY$/i, /^TOMORROW$/i,
    /^THIS_WEEK$/i, /^LAST_WEEK$/i, /^NEXT_WEEK$/i,
    /^THIS_MONTH$/i, /^LAST_MONTH$/i, /^NEXT_MONTH$/i,
    /^THIS_QUARTER$/i, /^LAST_QUARTER$/i, /^NEXT_QUARTER$/i,
    /^THIS_YEAR$/i, /^LAST_YEAR$/i, /^NEXT_YEAR$/i,
    /^LAST_N_DAYS:\d+$/i, /^NEXT_N_DAYS:\d+$/i, /^N_DAYS_AGO:\d+$/i,
    /^LAST_N_MONTHS:\d+$/i, /^NEXT_N_MONTHS:\d+$/i,
    /^LAST_N_YEARS:\d+$/i, /^NEXT_N_YEARS:\d+$/i,
    /^LAST_90_DAYS$/i, /^NEXT_90_DAYS$/i
  ];

  function isDateLiteral(str) {
    for (var i = 0; i < DATE_LITERAL_PATTERNS.length; i++) {
      if (DATE_LITERAL_PATTERNS[i].test(str)) return true;
    }
    return false;
  }

  /* Resolve a SOQL Date Literal relative to DB.referenceDate (2026-06-15) */
  function resolveDateRange(lit) {
    var upper = lit.toUpperCase();
    var refParts = DB.referenceDate.split('-').map(Number);
    var refYear = refParts[0];
    var refMonth = refParts[1]; // 1-12
    var refDay = refParts[2];

    function fmt(y, m, d) {
      var mm = String(m).padStart(2, '0');
      var dd = String(d).padStart(2, '0');
      return y + '-' + mm + '-' + dd;
    }

    function addDays(days) {
      var dt = new Date(Date.UTC(refYear, refMonth - 1, refDay + days));
      return dt.toISOString().slice(0, 10);
    }

    function lastDayOfMonth(y, m) {
      return new Date(Date.UTC(y, m, 0)).getUTCDate();
    }

    if (upper === 'TODAY') return { start: fmt(refYear, refMonth, refDay), end: fmt(refYear, refMonth, refDay) };
    if (upper === 'YESTERDAY') { var y = addDays(-1); return { start: y, end: y }; }
    if (upper === 'TOMORROW') { var t = addDays(1); return { start: t, end: t }; }
    if (upper === 'THIS_WEEK') return { start: '2026-06-14', end: '2026-06-20' };
    if (upper === 'LAST_WEEK') return { start: '2026-06-07', end: '2026-06-13' };
    if (upper === 'NEXT_WEEK') return { start: '2026-06-21', end: '2026-06-27' };
    if (upper === 'THIS_MONTH') return { start: fmt(refYear, refMonth, 1), end: fmt(refYear, refMonth, lastDayOfMonth(refYear, refMonth)) };
    if (upper === 'LAST_MONTH') {
      var lm = refMonth === 1 ? 12 : refMonth - 1;
      var ly = refMonth === 1 ? refYear - 1 : refYear;
      return { start: fmt(ly, lm, 1), end: fmt(ly, lm, lastDayOfMonth(ly, lm)) };
    }
    if (upper === 'NEXT_MONTH') {
      var nm = refMonth === 12 ? 1 : refMonth + 1;
      var ny = refMonth === 12 ? refYear + 1 : refYear;
      return { start: fmt(ny, nm, 1), end: fmt(ny, nm, lastDayOfMonth(ny, nm)) };
    }
    if (upper === 'THIS_QUARTER') return { start: '2026-04-01', end: '2026-06-30' };
    if (upper === 'LAST_QUARTER') return { start: '2026-01-01', end: '2026-03-31' };
    if (upper === 'NEXT_QUARTER') return { start: '2026-07-01', end: '2026-09-30' };
    if (upper === 'THIS_YEAR') return { start: refYear + '-01-01', end: refYear + '-12-31' };
    if (upper === 'LAST_YEAR') return { start: (refYear - 1) + '-01-01', end: (refYear - 1) + '-12-31' };
    if (upper === 'NEXT_YEAR') return { start: (refYear + 1) + '-01-01', end: (refYear + 1) + '-12-31' };
    if (upper === 'LAST_90_DAYS') return { start: addDays(-90), end: fmt(refYear, refMonth, refDay) };
    if (upper === 'NEXT_90_DAYS') return { start: addDays(1), end: addDays(90) };

    var mDays;
    if ((mDays = /^LAST_N_DAYS:(\d+)$/.exec(upper))) {
      var n = parseInt(mDays[1], 10);
      return { start: addDays(-n), end: fmt(refYear, refMonth, refDay) };
    }
    if ((mDays = /^NEXT_N_DAYS:(\d+)$/.exec(upper))) {
      var n2 = parseInt(mDays[1], 10);
      return { start: addDays(1), end: addDays(n2) };
    }
    if ((mDays = /^N_DAYS_AGO:(\d+)$/.exec(upper))) {
      var dAgo = addDays(-parseInt(mDays[1], 10));
      return { start: dAgo, end: dAgo };
    }
    return null;
  }

  /* ---------------- Tokenizer ---------------- */
  function tokenize(input) {
    var tokens = [];
    var i = 0;
    var len = input.length;

    while (i < len) {
      var ch = input[i];

      if (/\s/.test(ch)) {
        i++;
        continue;
      }

      // Single-quoted string literal
      if (ch === "'") {
        var str = '';
        i++;
        while (i < len) {
          if (input[i] === '\\' && i + 1 < len) {
            str += '\\' + input[i + 1];
            i += 2;
          } else if (input[i] === "'") {
            i++;
            break;
          } else {
            str += input[i];
            i++;
          }
        }
        tokens.push({ type: 'STRING', value: str, raw: "'" + str + "'" });
        continue;
      }

      // Two-char operators
      var two = input.slice(i, i + 2);
      if (two === '!=' || two === '<=' || two === '>=' || two === '<>') {
        tokens.push({ type: 'OP', value: two === '<>' ? '!=' : two, raw: two });
        i += 2;
        continue;
      }

      // Single-char operators & punctuation
      if (ch === '=' || ch === '<' || ch === '>') {
        tokens.push({ type: 'OP', value: ch, raw: ch });
        i++;
        continue;
      }
      if (ch === '(' || ch === ')' || ch === ',') {
        tokens.push({ type: 'PUNCT', value: ch, raw: ch });
        i++;
        continue;
      }

      // ISO Date or DateTime literal (YYYY-MM-DD or YYYY-MM-DDTHH:MM:SSZ)
      var isoMatch = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})?)?/.exec(input.slice(i));
      if (isoMatch) {
        tokens.push({ type: 'DATE', value: isoMatch[0], raw: isoMatch[0] });
        i += isoMatch[0].length;
        continue;
      }

      // Number literal
      var numMatch = /^-?\d+(\.\d+)?/.exec(input.slice(i));
      if (numMatch) {
        tokens.push({ type: 'NUMBER', value: parseFloat(numMatch[0]), raw: numMatch[0] });
        i += numMatch[0].length;
        continue;
      }

      // Identifier, dotted path, or date literal with colon (LAST_N_DAYS:7)
      var idMatch = /^[A-Za-z_][A-Za-z0-9_.]*(:\d+)?/.exec(input.slice(i));
      if (idMatch) {
        var rawId = idMatch[0];
        var upperId = rawId.toUpperCase();
        if (isDateLiteral(rawId)) {
          tokens.push({ type: 'DATELIT', value: upperId, raw: rawId });
        } else if (upperId === 'NULL') {
          tokens.push({ type: 'NULL', value: null, raw: rawId });
        } else if (upperId === 'TRUE' || upperId === 'FALSE') {
          tokens.push({ type: 'BOOL', value: upperId === 'TRUE', raw: rawId });
        } else if (FUNCTIONS.has(upperId) && input[i + rawId.length] === '(') {
          tokens.push({ type: 'FUNC', value: upperId, raw: rawId });
        } else if (KEYWORDS.has(upperId)) {
          tokens.push({ type: 'KW', value: upperId, raw: rawId });
        } else {
          tokens.push({ type: 'IDENT', value: rawId, raw: rawId });
        }
        i += rawId.length;
        continue;
      }

      throw new Error('Unexpected character "' + ch + '" near: ' + input.slice(i, i + 20));
    }

    return tokens;
  }

  /* ---------------- Word-by-Word Explainer ---------------- */
  function buildWordExplanations(tokens, fromObjectName) {
    var items = [];
    var keywordHints = {
      SELECT: 'Starts the query and tells Salesforce WHICH columns (fields) you want to fetch.',
      FROM: 'Tells Salesforce WHICH object (table) to look inside.',
      WHERE: 'Starts the filter rule — only records that evaluate to TRUE survive.',
      AND: 'Logical AND — BOTH conditions on the left and right must be TRUE.',
      OR: 'Logical OR — AT LEAST ONE condition on the left or right must be TRUE.',
      NOT: 'Logical NOT — flips TRUE into FALSE and FALSE into TRUE.',
      IN: 'Checks if the field matches ANY value inside the list or subquery.',
      LIKE: 'Pattern-matching operator for text (% = any chars, _ = one char).',
      INCLUDES: 'Multi-select picklist filter checking whether selected values are present.',
      EXCLUDES: 'Multi-select picklist filter rejecting records that contain the values.',
      ORDER: 'Begins the sorting instruction (paired with BY).',
      BY: 'Completes ORDER BY or GROUP BY.',
      ASC: 'Sort Ascending (A→Z, smallest→largest, oldest→newest).',
      DESC: 'Sort Descending (Z→A, largest→smallest, newest→oldest).',
      NULLS: 'Controls whether blank (NULL) rows appear at the top or bottom.',
      FIRST: 'Places NULL values at the very top of sorted output.',
      LAST: 'Places NULL values at the very bottom of sorted output.',
      LIMIT: 'Caps the maximum number of rows returned.',
      OFFSET: 'Skips the first N rows (used for page-by-page pagination).',
      GROUP: 'Groups identical field values into buckets for summary math (paired with BY).',
      HAVING: 'Filters grouped buckets AFTER aggregates (COUNT, SUM, AVG) are calculated.',
      ALL: 'Used with ALL ROWS to include soft-deleted Recycle Bin records.',
      ROWS: 'Paired with ALL to query active + Recycle Bin + archived records.',
      WITH: 'Introduces a security or filtering modifier (USER_MODE, SECURITY_ENFORCED).',
      USER_MODE: 'Enforces object CRUD, field-level security, and sharing rules.',
      SYSTEM_MODE: 'Runs with full system visibility (bypasses FLS/CRUD/sharing).',
      SECURITY_ENFORCED: 'Legacy FLS/CRUD check on SELECT/FROM.',
      FOR: 'Introduces FOR VIEW, FOR REFERENCE, or FOR UPDATE.',
      UPDATE: 'Locks returned rows in Apex to prevent concurrent edits.',
      VIEW: 'Updates the user\'s Recently Viewed list.',
      REFERENCE: 'Updates the LastReferencedDate timestamp.',
      TYPEOF: 'Switches fields dynamically based on a polymorphic lookup\'s actual object type.',
      WHEN: 'Matches a specific object type inside TYPEOF.',
      THEN: 'Lists fields to return when the WHEN object type matches.',
      ELSE: 'Fallback fields when no WHEN object type matches.',
      END: 'Closes the TYPEOF block.'
    };

    var opHints = {
      '=': 'Equals — checks if left side matches right side (case-insensitive for text).',
      '!=': 'Not Equals — passes if different (in SOQL, NULL values also pass != value!).',
      '<': 'Less Than — strictly smaller (excludes equal values and NULLs).',
      '<=': 'Less Than or Equal — smaller OR exact boundary value.',
      '>': 'Greater Than — strictly larger (excludes equal values and NULLs).',
      '>=': 'Greater Than or Equal — larger OR exact boundary value.'
    };

    for (var i = 0; i < tokens.length; i++) {
      var tok = tokens[i];
      var prev = i > 0 ? tokens[i - 1] : null;

      if (tok.type === 'KW') {
        items.push({
          raw: tok.raw,
          cls: (tok.value === 'AND' || tok.value === 'OR' || tok.value === 'NOT' || tok.value === 'IN' || tok.value === 'LIKE' || tok.value === 'INCLUDES' || tok.value === 'EXCLUDES') ? 'tok-op' : 'tok-kw',
          role: 'Keyword',
          meaning: keywordHints[tok.value] || 'SOQL clause keyword.'
        });
      } else if (tok.type === 'OP') {
        items.push({
          raw: tok.raw,
          cls: 'tok-op',
          role: 'Operator',
          meaning: opHints[tok.value] || 'Comparison operator.'
        });
      } else if (tok.type === 'FUNC') {
        items.push({
          raw: tok.raw,
          cls: 'tok-fn',
          role: 'Function',
          meaning: 'Built-in SOQL function ' + tok.value + '(...) that computes or transforms values.'
        });
      } else if (tok.type === 'STRING') {
        items.push({
          raw: tok.raw,
          cls: 'tok-val',
          role: 'Text Literal',
          meaning: 'Fixed text string value wrapped in required single quotes.'
        });
      } else if (tok.type === 'NUMBER') {
        items.push({
          raw: tok.raw,
          cls: 'tok-val',
          role: 'Number Literal',
          meaning: 'Numeric value (never wrapped in quotes or commas).'
        });
      } else if (tok.type === 'BOOL') {
        items.push({
          raw: tok.raw,
          cls: 'tok-val',
          role: 'Boolean',
          meaning: 'Checkbox true/false literal (no quotes).'
        });
      } else if (tok.type === 'NULL') {
        items.push({
          raw: tok.raw,
          cls: 'tok-val',
          role: 'NULL Value',
          meaning: 'Represents an empty / missing / blank value in the database.'
        });
      } else if (tok.type === 'DATE' || tok.type === 'DATELIT') {
        items.push({
          raw: tok.raw,
          cls: 'tok-val',
          role: tok.type === 'DATELIT' ? 'Date Literal' : 'ISO Date',
          meaning: tok.type === 'DATELIT'
            ? 'Dynamic relative date window evaluated against TODAY (' + DB.referenceDate + ').'
            : 'Exact ISO-8601 date/timestamp (unquoted in SOQL!).'
        });
      } else if (tok.type === 'PUNCT') {
        var pMeaning = tok.value === ',' ? 'Separates multiple fields or list items.'
          : tok.value === '(' ? 'Opens a group, function call, list, or nested subquery.'
            : 'Closes the matching opening parenthesis.';
        items.push({ raw: tok.raw, cls: 'tok-punct', role: 'Punctuation', meaning: pMeaning });
      } else if (tok.type === 'IDENT') {
        var isFromObj = prev && prev.type === 'KW' && prev.value === 'FROM';
        if (isFromObj) {
          var isCustom = /__c$/i.test(tok.raw);
          var isChildRel = /__r$/i.test(tok.raw) || (fromObjectName && tok.raw.toLowerCase() !== fromObjectName.toLowerCase() && !DB.getObject(tok.raw));
          items.push({
            raw: tok.raw,
            cls: isChildRel ? 'tok-rel' : 'tok-obj',
            role: isChildRel ? 'Child Relationship' : (isCustom ? 'Custom Object' : 'Standard Object'),
            meaning: isChildRel
              ? 'Child relationship name pointing down from parent to related child records.'
              : 'Target Salesforce object (table) whose records are being queried.'
          });
        } else if (tok.raw.indexOf('.') !== -1) {
          items.push({
            raw: tok.raw,
            cls: 'tok-rel',
            role: 'Parent Lookup Path',
            meaning: 'Dot notation walking UP from child to parent record to fetch a parent field.'
          });
        } else {
          items.push({
            raw: tok.raw,
            cls: 'tok-fld',
            role: /__c$/i.test(tok.raw) ? 'Custom Field' : 'Field / Alias',
            meaning: 'Column API name (or custom alias) on the object.'
          });
        }
      }
    }
    return items;
  }

  /* ---------------- Recursive Descent Parser ---------------- */
  function Parser(tokens) {
    this.tokens = tokens;
    this.pos = 0;
  }

  Parser.prototype.peek = function (offset) {
    return this.tokens[this.pos + (offset || 0)] || null;
  };

  Parser.prototype.consume = function () {
    return this.tokens[this.pos++];
  };

  Parser.prototype.matchKw = function (kw) {
    var t = this.peek();
    if (t && t.type === 'KW' && t.value === kw) {
      this.pos++;
      return true;
    }
    return false;
  };

  Parser.prototype.expectKw = function (kw) {
    if (!this.matchKw(kw)) {
      var t = this.peek();
      throw new Error('Expected keyword ' + kw + ', but found ' + (t ? '"' + t.raw + '"' : 'end of query'));
    }
  };

  Parser.prototype.parseQuery = function () {
    this.expectKw('SELECT');
    var selectItems = this.parseSelectList();
    this.expectKw('FROM');
    var fromTok = this.consume();
    if (!fromTok || fromTok.type !== 'IDENT') {
      throw new Error('Expected an object name after FROM.');
    }

    var ast = {
      select: selectItems,
      from: fromTok.raw,
      where: null,
      groupBy: null,
      having: null,
      orderBy: null,
      limit: null,
      offset: null,
      allRows: false,
      securityMode: null,
      forClause: null
    };

    // Optional WITH SECURITY_ENFORCED / USER_MODE / SYSTEM_MODE
    if (this.matchKw('WITH')) {
      var modeTok = this.consume();
      ast.securityMode = modeTok ? modeTok.raw.toUpperCase() : 'USER_MODE';
    }

    if (this.matchKw('WHERE')) {
      ast.where = this.parseOrExpr();
    }

    if (this.matchKw('WITH')) {
      var modeTok2 = this.consume();
      ast.securityMode = modeTok2 ? modeTok2.raw.toUpperCase() : 'USER_MODE';
    }

    if (this.matchKw('GROUP')) {
      this.expectKw('BY');
      ast.groupBy = [];
      if (this.matchKw('ROLLUP') || this.matchKw('CUBE')) {
        var mod = this.tokens[this.pos - 1].value;
        ast.groupModifier = mod;
        this.expectPunct('(');
        do {
          ast.groupBy.push(this.parseGroupExpr());
        } while (this.matchPunct(','));
        this.expectPunct(')');
      } else {
        do {
          ast.groupBy.push(this.parseGroupExpr());
        } while (this.matchPunct(','));
      }
    }

    if (this.matchKw('HAVING')) {
      ast.having = this.parseOrExpr();
    }

    if (this.matchKw('ORDER')) {
      this.expectKw('BY');
      ast.orderBy = [];
      do {
        var expr = this.parseOrderExpr();
        var dir = 'ASC';
        if (this.matchKw('ASC')) dir = 'ASC';
        else if (this.matchKw('DESC')) dir = 'DESC';
        var nullsOrder = 'FIRST'; // Salesforce default is NULLS FIRST for ASC!
        if (this.matchKw('NULLS')) {
          if (this.matchKw('FIRST')) nullsOrder = 'FIRST';
          else if (this.matchKw('LAST')) nullsOrder = 'LAST';
          else throw new Error('Expected FIRST or LAST after NULLS.');
        }
        ast.orderBy.push({ expr: expr, dir: dir, nulls: nullsOrder });
      } while (this.matchPunct(','));
    }

    if (this.matchKw('LIMIT')) {
      var limTok = this.consume();
      if (!limTok || limTok.type !== 'NUMBER') throw new Error('Expected a number after LIMIT.');
      ast.limit = Math.floor(limTok.value);
    }

    if (this.matchKw('OFFSET')) {
      var offTok = this.consume();
      if (!offTok || offTok.type !== 'NUMBER') throw new Error('Expected a number after OFFSET.');
      ast.offset = Math.floor(offTok.value);
    }

    if (this.matchKw('FOR')) {
      var forTok = this.consume();
      ast.forClause = forTok ? forTok.raw.toUpperCase() : 'VIEW';
    }

    if (this.matchKw('ALL')) {
      this.expectKw('ROWS');
      ast.allRows = true;
    }

    return ast;
  };

  Parser.prototype.matchPunct = function (p) {
    var t = this.peek();
    if (t && t.type === 'PUNCT' && t.value === p) {
      this.pos++;
      return true;
    }
    return false;
  };

  Parser.prototype.expectPunct = function (p) {
    if (!this.matchPunct(p)) {
      var t = this.peek();
      throw new Error('Expected "' + p + '", found ' + (t ? '"' + t.raw + '"' : 'end of query'));
    }
  };

  Parser.prototype.parseSelectList = function () {
    var list = [];
    do {
      var t = this.peek();
      if (!t) throw new Error('Unexpected end of SELECT list.');

      // Parent-to-child subquery: (SELECT ... FROM Contacts ...)
      if (t.type === 'PUNCT' && t.value === '(') {
        this.consume();
        var sub = this.parseQuery();
        this.expectPunct(')');
        list.push({ kind: 'subquery', query: sub });
      }
      // Polymorphic TYPEOF
      else if (t.type === 'KW' && t.value === 'TYPEOF') {
        this.consume();
        var relTok = this.consume();
        var branches = [];
        var elseFields = [];
        while (this.matchKw('WHEN')) {
          var objTok = this.consume();
          this.expectKw('THEN');
          var flds = [];
          do {
            flds.push(this.consume().raw);
          } while (this.matchPunct(','));
          branches.push({ objectName: objTok.raw, fields: flds });
        }
        if (this.matchKw('ELSE')) {
          do {
            elseFields.push(this.consume().raw);
          } while (this.matchPunct(','));
        }
        this.expectKw('END');
        list.push({ kind: 'typeof', relation: relTok.raw, branches: branches, elseFields: elseFields });
      }
      // Function call: COUNT(), SUM(Amount), CALENDAR_YEAR(CloseDate), FIELDS(STANDARD), FORMAT(Amount)
      else if (t.type === 'FUNC') {
        var fnTok = this.consume();
        this.expectPunct('(');
        var arg = null;
        if (!this.matchPunct(')')) {
          var argTok = this.consume();
          arg = argTok.raw;
          this.expectPunct(')');
        }
        var alias = null;
        var nextT = this.peek();
        if (nextT && nextT.type === 'IDENT') {
          alias = this.consume().raw;
        }
        list.push({ kind: 'func', fn: fnTok.value, arg: arg, alias: alias });
      }
      // Normal field or parent dot path
      else if (t.type === 'IDENT') {
        var fldTok = this.consume();
        var fAlias = null;
        var next2 = this.peek();
        if (next2 && next2.type === 'IDENT') {
          fAlias = this.consume().raw;
        }
        list.push({ kind: 'field', name: fldTok.raw, alias: fAlias });
      } else {
        throw new Error('Unexpected token in SELECT list: "' + t.raw + '"');
      }
    } while (this.matchPunct(','));
    return list;
  };

  Parser.prototype.parseGroupExpr = function () {
    var t = this.peek();
    if (t && t.type === 'FUNC') {
      var fn = this.consume().value;
      this.expectPunct('(');
      var arg = this.consume().raw;
      this.expectPunct(')');
      return { kind: 'func', fn: fn, arg: arg };
    }
    return { kind: 'field', name: this.consume().raw };
  };

  Parser.prototype.parseOrderExpr = function () {
    return this.parseGroupExpr();
  };

  Parser.prototype.parseOrExpr = function () {
    var left = this.parseAndExpr();
    while (this.matchKw('OR')) {
      var right = this.parseAndExpr();
      left = { kind: 'logical', op: 'OR', left: left, right: right };
    }
    return left;
  };

  Parser.prototype.parseAndExpr = function () {
    var left = this.parseNotExpr();
    while (this.matchKw('AND')) {
      var right = this.parseNotExpr();
      left = { kind: 'logical', op: 'AND', left: left, right: right };
    }
    return left;
  };

  Parser.prototype.parseNotExpr = function () {
    if (this.matchKw('NOT')) {
      return { kind: 'not', expr: this.parseNotExpr() };
    }
    return this.parsePrimaryExpr();
  };

  Parser.prototype.parsePrimaryExpr = function () {
    if (this.matchPunct('(')) {
      var inner = this.parseOrExpr();
      this.expectPunct(')');
      return inner;
    }

    // Left operand: field or function(field)
    var lhs;
    var t = this.peek();
    if (t && t.type === 'FUNC') {
      var fn = this.consume().value;
      this.expectPunct('(');
      var arg = this.matchPunct(')') ? null : this.consume().raw;
      if (arg !== null) this.expectPunct(')');
      lhs = { kind: 'func', fn: fn, arg: arg };
    } else if (t && t.type === 'IDENT') {
      lhs = { kind: 'field', name: this.consume().raw };
    } else {
      throw new Error('Expected field name in WHERE/HAVING near: ' + (t ? t.raw : 'end'));
    }

    // Operator: =, !=, <, <=, >, >=, LIKE, IN, NOT IN, INCLUDES, EXCLUDES
    var opTok = this.peek();
    if (!opTok) throw new Error('Expected operator after "' + (lhs.name || lhs.fn) + '".');

    if (opTok.type === 'KW' && opTok.value === 'NOT') {
      this.consume();
      this.expectKw('IN');
      return this.parseInRight(lhs, 'NOT IN');
    }

    if (opTok.type === 'KW' && (opTok.value === 'IN' || opTok.value === 'INCLUDES' || opTok.value === 'EXCLUDES')) {
      var kwOp = this.consume().value;
      return this.parseInRight(lhs, kwOp);
    }

    if (opTok.type === 'KW' && opTok.value === 'LIKE') {
      this.consume();
      var rhsLike = this.parseValue();
      return { kind: 'compare', op: 'LIKE', lhs: lhs, rhs: rhsLike };
    }

    if (opTok.type === 'OP') {
      var op = this.consume().value;
      var rhs = this.parseValue();
      return { kind: 'compare', op: op, lhs: lhs, rhs: rhs };
    }

    throw new Error('Unexpected operator "' + opTok.raw + '" in condition.');
  };

  Parser.prototype.parseInRight = function (lhs, op) {
    this.expectPunct('(');
    var next = this.peek();
    if (next && next.type === 'KW' && next.value === 'SELECT') {
      var subQuery = this.parseQuery();
      this.expectPunct(')');
      return { kind: 'subjoin', op: op, lhs: lhs, query: subQuery };
    }
    var vals = [];
    if (!this.matchPunct(')')) {
      do {
        vals.push(this.parseValue());
      } while (this.matchPunct(','));
      this.expectPunct(')');
    }
    return { kind: 'listop', op: op, lhs: lhs, values: vals };
  };

  Parser.prototype.parseValue = function () {
    var t = this.consume();
    if (!t) throw new Error('Expected a value after operator.');
    if (t.type === 'STRING') return { type: 'STRING', value: t.value };
    if (t.type === 'NUMBER') return { type: 'NUMBER', value: t.value };
    if (t.type === 'BOOL') return { type: 'BOOL', value: t.value };
    if (t.type === 'NULL') return { type: 'NULL', value: null };
    if (t.type === 'DATE') return { type: 'DATE', value: t.value };
    if (t.type === 'DATELIT') return { type: 'DATELIT', value: t.value };
    throw new Error('Expected literal value, got "' + t.raw + '"');
  };

  /* ---------------- Path & Field Evaluation ---------------- */
  function resolveFieldPath(record, objectDef, path) {
    if (!record || !objectDef) return null;
    if (path.indexOf('.') === -1) {
      var val = DB.getField(record, path);
      return val === undefined ? null : val;
    }

    var parts = path.split('.');
    var currentRec = record;
    var currentObj = objectDef;

    for (var i = 0; i < parts.length - 1; i++) {
      var relName = parts[i];
      var relDef = findRelDef(currentObj.parentRelationships, relName);
      if (!relDef) return null;
      var fkVal = DB.getField(currentRec, relDef.field);
      if (!fkVal) return null;
      var found = DB.findRecordById(fkVal, relDef.target);
      if (!found) return null;
      currentRec = found.record;
      currentObj = DB.getObject(found.objectName);
      if (i === parts.length - 2 && parts[parts.length - 1].toLowerCase() === 'type') {
        return found.objectName;
      }
    }

    var finalVal = DB.getField(currentRec, parts[parts.length - 1]);
    return finalVal === undefined ? null : finalVal;
  }

  function findRelDef(map, relName) {
    if (!map) return null;
    var target = relName.toLowerCase();
    var keys = Object.keys(map);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].toLowerCase() === target) return map[keys[i]];
    }
    return null;
  }

  function evalDateFunction(fn, rawVal) {
    if (!rawVal) return null;
    var s = String(rawVal);
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}))?/.exec(s);
    if (!m) return null;
    var y = parseInt(m[1], 10);
    var mo = parseInt(m[2], 10);
    var d = parseInt(m[3], 10);
    var h = m[4] ? parseInt(m[4], 10) : 0;

    if (fn === 'CALENDAR_YEAR' || fn === 'FISCAL_YEAR') return y;
    if (fn === 'CALENDAR_MONTH') return mo;
    if (fn === 'CALENDAR_QUARTER' || fn === 'FISCAL_QUARTER') return Math.ceil(mo / 3);
    if (fn === 'DAY_IN_MONTH') return d;
    if (fn === 'DAY_IN_WEEK') return new Date(Date.UTC(y, mo - 1, d)).getUTCDay() + 1; // 1=Sun..7=Sat
    if (fn === 'DAY_ONLY') return m[1] + '-' + m[2] + '-' + m[3];
    if (fn === 'HOUR_IN_DAY') return h;
    return rawVal;
  }

  function evalScalarExpr(record, objectDef, expr) {
    if (expr.kind === 'field') {
      return resolveFieldPath(record, objectDef, expr.name);
    }
    if (expr.kind === 'func') {
      var v = expr.arg ? resolveFieldPath(record, objectDef, expr.arg) : null;
      if (expr.fn === 'FORMAT') {
        if (v === null) return null;
        if (typeof v === 'number') return '$' + v.toLocaleString('en-US');
        return String(v);
      }
      if (expr.fn === 'TOLABEL') return v;
      if (expr.fn === 'CONVERTCURRENCY') return v;
      return evalDateFunction(expr.fn, v);
    }
    return null;
  }

  /* LIKE pattern matcher (% and _, supporting \% and \_) */
  function matchLike(text, pattern) {
    if (text === null || text === undefined) return false;
    var str = String(text);
    var rx = '^';
    for (var i = 0; i < pattern.length; i++) {
      var ch = pattern[i];
      if (ch === '\\' && i + 1 < pattern.length) {
        rx += pattern[i + 1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        i++;
      } else if (ch === '%') {
        rx += '.*';
      } else if (ch === '_') {
        rx += '.';
      } else {
        rx += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }
    }
    rx += '$';
    return new RegExp(rx, 'i').test(str);
  }

  /* Evaluate WHERE expression on a single record and return { pass, reason } */
  function evalCondition(node, record, objectDef, subjoinCache) {
    if (!node) return { pass: true, reason: 'No WHERE filter' };

    if (node.kind === 'logical') {
      var l = evalCondition(node.left, record, objectDef, subjoinCache);
      var r = evalCondition(node.right, record, objectDef, subjoinCache);
      if (node.op === 'AND') {
        var passAnd = l.pass && r.pass;
        return { pass: passAnd, reason: '(' + l.reason + ') AND (' + r.reason + ')' };
      }
      var passOr = l.pass || r.pass;
      return { pass: passOr, reason: '(' + l.reason + ') OR (' + r.reason + ')' };
    }

    if (node.kind === 'not') {
      var inner = evalCondition(node.expr, record, objectDef, subjoinCache);
      return { pass: !inner.pass, reason: 'NOT (' + inner.reason + ')' };
    }

    var lhsVal = evalScalarExpr(record, objectDef, node.lhs);
    var lhsLabel = node.lhs.kind === 'func' ? node.lhs.fn + '(' + node.lhs.arg + ')' : node.lhs.name;

    if (node.kind === 'subjoin') {
      var key = JSON.stringify(node.query);
      if (!subjoinCache[key]) {
        var subRes = executeAst(node.query);
        var idSet = new Set();
        for (var s = 0; s < subRes.rows.length; s++) {
          var firstCol = subRes.columns[0];
          var val = subRes.rows[s][firstCol];
          if (val !== null && val !== undefined) idSet.add(String(val));
        }
        subjoinCache[key] = idSet;
      }
      var set = subjoinCache[key];
      var isIn = lhsVal !== null && set.has(String(lhsVal));
      var passSub = node.op === 'IN' ? isIn : !isIn;
      return {
        pass: passSub,
        reason: lhsLabel + '=' + formatVal(lhsVal) + (passSub ? ' matched ' : ' did not match ') + node.op + ' subquery (' + set.size + ' IDs)'
      };
    }

    if (node.kind === 'listop') {
      if (node.op === 'IN' || node.op === 'NOT IN') {
        var matched = false;
        for (var i = 0; i < node.values.length; i++) {
          if (valuesEqual(lhsVal, node.values[i].value, node.values[i].type)) {
            matched = true;
            break;
          }
        }
        var passIn = node.op === 'IN' ? matched : !matched;
        return {
          pass: passIn,
          reason: lhsLabel + ' is ' + formatVal(lhsVal) + (passIn ? ' (passes ' + node.op + ')' : ' (fails ' + node.op + ')')
        };
      }

      if (node.op === 'INCLUDES' || node.op === 'EXCLUDES') {
        var recSkills = lhsVal ? String(lhsVal).split(';').map(function (x) { return x.trim().toLowerCase(); }) : [];
        var anyClauseMatches = false;
        for (var j = 0; j < node.values.length; j++) {
          var requiredAll = String(node.values[j].value).split(';').map(function (x) { return x.trim().toLowerCase(); });
          var allPresent = true;
          for (var k = 0; k < requiredAll.length; k++) {
            if (recSkills.indexOf(requiredAll[k]) === -1) {
              allPresent = false;
              break;
            }
          }
          if (allPresent) {
            anyClauseMatches = true;
            break;
          }
        }
        var passMsp = node.op === 'INCLUDES' ? anyClauseMatches : !anyClauseMatches;
        return {
          pass: passMsp,
          reason: lhsLabel + '=' + formatVal(lhsVal) + ' → ' + (passMsp ? 'PASS ' : 'FAIL ') + node.op
        };
      }
    }

    if (node.kind === 'compare') {
      var rhs = node.rhs;
      var op = node.op;

      // Date Literal comparison (range-aware!)
      if (rhs.type === 'DATELIT') {
        var range = resolveDateRange(rhs.value);
        if (!range || lhsVal === null) {
          return { pass: false, reason: lhsLabel + ' is NULL (cannot match ' + rhs.value + ')' };
        }
        var dStr = String(lhsVal).slice(0, 10);
        var dPass = false;
        if (op === '=') dPass = dStr >= range.start && dStr <= range.end;
        else if (op === '!=') dPass = dStr < range.start || dStr > range.end;
        else if (op === '<') dPass = dStr < range.start;
        else if (op === '<=') dPass = dStr <= range.end;
        else if (op === '>') dPass = dStr > range.end;
        else if (op === '>=') dPass = dStr >= range.start;
        return {
          pass: dPass,
          reason: lhsLabel + '=' + dStr + ' vs ' + rhs.value + ' [' + range.start + '..' + range.end + ']'
        };
      }

      if (op === 'LIKE') {
        var likePass = matchLike(lhsVal, rhs.value);
        return { pass: likePass, reason: lhsLabel + '=' + formatVal(lhsVal) + (likePass ? ' matches ' : ' misses ') + "'" + rhs.value + "'" };
      }

      if (rhs.type === 'NULL') {
        var isNull = lhsVal === null || lhsVal === undefined;
        var nullPass = op === '=' ? isNull : (op === '!=' ? !isNull : false);
        return { pass: nullPass, reason: lhsLabel + ' is ' + formatVal(lhsVal) };
      }

      // SOQL quirk: != non-null INCLUDES null rows!
      if (op === '!=') {
        var neqPass = !valuesEqual(lhsVal, rhs.value, rhs.type);
        return {
          pass: neqPass,
          reason: lhsLabel + '=' + formatVal(lhsVal) + ' != ' + formatVal(rhs.value) + (lhsVal === null ? ' (SOQL includes NULL!)' : '')
        };
      }

      if (op === '=') {
        var eqPass = valuesEqual(lhsVal, rhs.value, rhs.type);
        return { pass: eqPass, reason: lhsLabel + '=' + formatVal(lhsVal) + (eqPass ? ' == ' : ' != ') + formatVal(rhs.value) };
      }

      // Relational comparisons (<, <=, >, >=) never match NULL
      if (lhsVal === null || lhsVal === undefined) {
        return { pass: false, reason: lhsLabel + ' is NULL (excluded by ' + op + ')' };
      }

      var a = lhsVal;
      var b = rhs.value;
      if (rhs.type === 'DATE') {
        if (String(rhs.value).indexOf('T') !== -1) {
          a = parseIsoTimestampMs(lhsVal);
          b = parseIsoTimestampMs(rhs.value);
        } else {
          a = String(lhsVal).slice(0, 10);
          b = String(rhs.value).slice(0, 10);
        }
      } else if (typeof a === 'string' && typeof b === 'string') {
        a = a.toLowerCase();
        b = b.toLowerCase();
      }
      var relPass = false;
      if (op === '<') relPass = a < b;
      else if (op === '<=') relPass = a <= b;
      else if (op === '>') relPass = a > b;
      else if (op === '>=') relPass = a >= b;
      return { pass: relPass, reason: lhsLabel + '=' + formatVal(lhsVal) + (relPass ? ' ' + op + ' ' : ' not ' + op + ' ') + formatVal(rhs.value) };
    }

    return { pass: false, reason: 'Unsupported expression' };
  }

  /* Normalize ISO Date/DateTime (including timezone offsets like +05:30) to epoch ms */
  function parseIsoTimestampMs(str) {
    if (!str) return NaN;
    var s = String(str);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      return Date.parse(s + 'T00:00:00Z');
    }
    return Date.parse(s);
  }

  function valuesEqual(a, b, rhsType) {
    if (a === null || a === undefined) return b === null || b === undefined;
    if (b === null || b === undefined) return false;
    if (rhsType === 'DATE') {
      var bs = String(b);
      if (bs.indexOf('T') !== -1) {
        return parseIsoTimestampMs(a) === parseIsoTimestampMs(bs);
      }
      return String(a).slice(0, 10) === bs;
    }
    if (typeof a === 'string' && typeof b === 'string') {
      return a.toLowerCase() === b.toLowerCase();
    }
    return a === b;
  }

  function formatVal(v) {
    if (v === null || v === undefined) return 'NULL';
    if (typeof v === 'string') return "'" + v + "'";
    return String(v);
  }

  /* ---------------- Aggregates & Grouping ---------------- */
  var AGG_FUNCS = new Set(['COUNT', 'COUNT_DISTINCT', 'SUM', 'AVG', 'MIN', 'MAX']);

  function hasAggregate(selectItems) {
    for (var i = 0; i < selectItems.length; i++) {
      if (selectItems[i].kind === 'func' && AGG_FUNCS.has(selectItems[i].fn)) return true;
    }
    return false;
  }

  function computeAggregate(fn, arg, records, objectDef) {
    if (fn === 'COUNT') {
      if (!arg) return records.length;
      var cnt = 0;
      for (var i = 0; i < records.length; i++) {
        var v = resolveFieldPath(records[i], objectDef, arg);
        if (v !== null && v !== undefined) cnt++;
      }
      return cnt;
    }
    if (fn === 'COUNT_DISTINCT') {
      var seen = new Set();
      for (var j = 0; j < records.length; j++) {
        var dv = resolveFieldPath(records[j], objectDef, arg);
        if (dv !== null && dv !== undefined) seen.add(String(dv));
      }
      return seen.size;
    }

    var vals = [];
    for (var k = 0; k < records.length; k++) {
      var nv = resolveFieldPath(records[k], objectDef, arg);
      if (nv !== null && nv !== undefined) vals.push(nv);
    }
    if (vals.length === 0) return null;

    if (fn === 'SUM') {
      var total = 0;
      for (var s = 0; s < vals.length; s++) total += Number(vals[s]);
      return total;
    }
    if (fn === 'AVG') {
      var sum = 0;
      for (var a = 0; a < vals.length; a++) sum += Number(vals[a]);
      return Math.round((sum / vals.length) * 100) / 100;
    }
    if (fn === 'MIN') {
      var mn = vals[0];
      for (var m = 1; m < vals.length; m++) if (vals[m] < mn) mn = vals[m];
      return mn;
    }
    if (fn === 'MAX') {
      var mx = vals[0];
      for (var x = 1; x < vals.length; x++) if (vals[x] > mx) mx = vals[x];
      return mx;
    }
    return null;
  }

  /* ---------------- Query Executor ---------------- */
  function executeAst(ast) {
    var objDef = DB.getObject(ast.from);
    if (!objDef) {
      throw new Error('Unknown Salesforce Object "' + ast.from + '". Available objects: ' + Object.keys(DB.objects).join(', '));
    }

    var trace = [];

    // Step 1: FROM — load rows (excluding IsDeleted unless ALL ROWS)
    var sourceRows = [];
    for (var i = 0; i < objDef.records.length; i++) {
      var rec = objDef.records[i];
      if (!ast.allRows && rec.IsDeleted) continue;
      sourceRows.push(rec);
    }
    trace.push({
      step: 'FROM',
      title: '1. FROM ' + objDef.apiName + (ast.allRows ? ' ALL ROWS' : ''),
      summary: 'Loaded ' + sourceRows.length + ' ' + (ast.allRows ? 'active + deleted' : 'active') + ' records from ' + objDef.apiName + '.',
      rows: sourceRows
    });

    // Step 2: WHERE — filter row by row
    var subjoinCache = {};
    var whereTrace = [];
    var filteredRows = [];
    for (var w = 0; w < sourceRows.length; w++) {
      var row = sourceRows[w];
      var verdict = evalCondition(ast.where, row, objDef, subjoinCache);
      whereTrace.push({ record: row, pass: verdict.pass, reason: verdict.reason });
      if (verdict.pass) filteredRows.push(row);
    }
    if (ast.where) {
      trace.push({
        step: 'WHERE',
        title: '2. WHERE Filter',
        summary: filteredRows.length + ' of ' + sourceRows.length + ' rows passed the condition.',
        evaluations: whereTrace
      });
    }

    // Aggregate / GROUP BY branch
    var isAgg = hasAggregate(ast.select) || (ast.groupBy && ast.groupBy.length > 0);
    var resultRows = [];
    var columns = [];

    if (isAgg) {
      var buckets = new Map();
      var groupExprs = ast.groupBy || [];
      for (var g = 0; g < filteredRows.length; g++) {
        var r = filteredRows[g];
        var keyParts = [];
        for (var ge = 0; ge < groupExprs.length; ge++) {
          var gv = evalScalarExpr(r, objDef, groupExprs[ge]);
          keyParts.push(gv === null ? '__NULL__' : String(gv));
        }
        var bKey = groupExprs.length ? keyParts.join(' | ') : '__ALL__';
        if (!buckets.has(bKey)) {
          buckets.set(bKey, { key: bKey, rows: [] });
        }
        buckets.get(bKey).rows.push(r);
      }

      var bucketList = Array.from(buckets.values());
      if (bucketList.length === 0 && groupExprs.length === 0) {
        bucketList.push({ key: '__ALL__', rows: [] });
      }

      var exprCounter = 0;
      var colMeta = [];
      for (var si = 0; si < ast.select.length; si++) {
        var item = ast.select[si];
        var colName;
        if (item.kind === 'func') {
          colName = item.alias || ('expr' + (exprCounter++));
        } else {
          colName = item.alias || item.name;
        }
        columns.push(colName);
        colMeta.push({ colName: colName, item: item });
      }

      var bucketTrace = [];
      for (var b = 0; b < bucketList.length; b++) {
        var bkt = bucketList[b];
        var outObj = {};
        for (var cm = 0; cm < colMeta.length; cm++) {
          var it = colMeta[cm].item;
          var cname = colMeta[cm].colName;
          if (it.kind === 'func' && AGG_FUNCS.has(it.fn)) {
            outObj[cname] = computeAggregate(it.fn, it.arg, bkt.rows, objDef);
          } else if (it.kind === 'func') {
            outObj[cname] = bkt.rows.length ? evalScalarExpr(bkt.rows[0], objDef, it) : null;
          } else {
            outObj[cname] = bkt.rows.length ? resolveFieldPath(bkt.rows[0], objDef, it.name) : null;
          }
        }

        // Evaluate HAVING if present
        var passHaving = true;
        var havingReason = 'Passes';
        if (ast.having) {
          var hv = evalHavingNode(ast.having, bkt.rows, objDef);
          passHaving = hv.pass;
          havingReason = hv.reason;
        }
        bucketTrace.push({ key: bkt.key, count: bkt.rows.length, summary: outObj, pass: passHaving, reason: havingReason });
        if (passHaving) resultRows.push(outObj);
      }

      trace.push({
        step: 'GROUP_BY',
        title: '3. GROUP BY & Aggregates' + (ast.having ? ' + HAVING' : ''),
        summary: 'Formed ' + bucketList.length + ' bucket(s); ' + resultRows.length + ' survived.',
        buckets: bucketTrace
      });
    } else {
      // Standard row projection (SELECT + relationships + child subqueries + TYPEOF + FIELDS)
      var expandedSelect = [];
      for (var p = 0; p < ast.select.length; p++) {
        var sItem = ast.select[p];
        if (sItem.kind === 'func' && sItem.fn === 'FIELDS') {
          var mode = (sItem.arg || 'STANDARD').toUpperCase();
          for (var f = 0; f < objDef.fields.length; f++) {
            var fName = objDef.fields[f].name;
            var isCust = /__c$/i.test(fName);
            if (mode === 'ALL' || (mode === 'STANDARD' && !isCust) || (mode === 'CUSTOM' && isCust)) {
              expandedSelect.push({ kind: 'field', name: fName, alias: null });
            }
          }
        } else {
          expandedSelect.push(sItem);
        }
      }

      for (var c = 0; c < expandedSelect.length; c++) {
        var es = expandedSelect[c];
        if (es.kind === 'subquery') columns.push(es.query.from + ' (Subquery)');
        else if (es.kind === 'typeof') columns.push('TYPEOF ' + es.relation);
        else if (es.kind === 'func') columns.push(es.alias || (es.fn + '(' + (es.arg || '') + ')'));
        else columns.push(es.alias || es.name);
      }

      // Keep pair { rawRec, projected } so ORDER BY can sort even on unselected fields
      var pairs = [];
      for (var rIdx = 0; rIdx < filteredRows.length; rIdx++) {
        var src = filteredRows[rIdx];
        var proj = {};
        for (var eIdx = 0; eIdx < expandedSelect.length; eIdx++) {
          var sel = expandedSelect[eIdx];
          var colKey = columns[eIdx];

          if (sel.kind === 'subquery') {
            proj[colKey] = runChildSubquery(src, objDef, sel.query);
          } else if (sel.kind === 'typeof') {
            proj[colKey] = evalTypeof(src, objDef, sel);
          } else {
            proj[colKey] = evalScalarExpr(src, objDef, sel);
          }
        }
        pairs.push({ raw: src, proj: proj });
      }

      // ORDER BY
      if (ast.orderBy && ast.orderBy.length > 0) {
        pairs.sort(function (a, b) {
          for (var o = 0; o < ast.orderBy.length; o++) {
            var spec = ast.orderBy[o];
            var av = evalScalarExpr(a.raw, objDef, spec.expr);
            var bv = evalScalarExpr(b.raw, objDef, spec.expr);
            var aNull = av === null || av === undefined;
            var bNull = bv === null || bv === undefined;
            if (aNull && bNull) continue;
            if (aNull) return spec.nulls === 'FIRST' ? -1 : 1;
            if (bNull) return spec.nulls === 'FIRST' ? 1 : -1;
            if (typeof av === 'string' && typeof bv === 'string') {
              var cmpS = av.toLowerCase().localeCompare(bv.toLowerCase());
              if (cmpS !== 0) return spec.dir === 'ASC' ? cmpS : -cmpS;
            } else if (av !== bv) {
              return spec.dir === 'ASC' ? (av < bv ? -1 : 1) : (av > bv ? -1 : 1);
            }
          }
          return 0;
        });
        trace.push({
          step: 'ORDER_BY',
          title: 'ORDER BY',
          summary: 'Sorted ' + pairs.length + ' rows by ' + ast.orderBy.map(function (o) { return (o.expr.name || o.expr.fn) + ' ' + o.dir + ' NULLS ' + o.nulls; }).join(', ') + '.'
        });
      }

      for (var pr = 0; pr < pairs.length; pr++) {
        resultRows.push(pairs[pr].proj);
      }
    }

    // ORDER BY for aggregates
    if (isAgg && ast.orderBy && ast.orderBy.length > 0) {
      resultRows.sort(function (a, b) {
        for (var o = 0; o < ast.orderBy.length; o++) {
          var spec = ast.orderBy[o];
          var key = spec.expr.kind === 'func' ? findAggColumn(ast.select, spec.expr, columns) : spec.expr.name;
          var av = a[key];
          var bv = b[key];
          var aNull = av === null || av === undefined;
          var bNull = bv === null || bv === undefined;
          if (aNull && bNull) continue;
          if (aNull) return spec.nulls === 'FIRST' ? -1 : 1;
          if (bNull) return spec.nulls === 'FIRST' ? 1 : -1;
          if (av !== bv) {
            return spec.dir === 'ASC' ? (av < bv ? -1 : 1) : (av > bv ? -1 : 1);
          }
        }
        return 0;
      });
    }

    // OFFSET & LIMIT
    var totalBeforeSlice = resultRows.length;
    var startIdx = ast.offset ? Math.max(0, ast.offset) : 0;
    var endIdx = ast.limit !== null ? startIdx + Math.max(0, ast.limit) : resultRows.length;
    if (ast.offset || ast.limit !== null) {
      resultRows = resultRows.slice(startIdx, endIdx);
      trace.push({
        step: 'LIMIT_OFFSET',
        title: 'LIMIT / OFFSET',
        summary: 'Skipped ' + startIdx + ' row(s), kept ' + resultRows.length + ' of ' + totalBeforeSlice + ' rows.'
      });
    }

    return {
      objectName: objDef.apiName,
      columns: columns,
      rows: resultRows,
      totalMatchedBeforeLimit: totalBeforeSlice,
      trace: trace,
      ast: ast
    };
  }

  function findAggColumn(selectItems, expr, columns) {
    for (var i = 0; i < selectItems.length; i++) {
      var s = selectItems[i];
      if (s.kind === 'func' && s.fn === expr.fn && (s.arg || '').toLowerCase() === (expr.arg || '').toLowerCase()) {
        return columns[i];
      }
    }
    return columns[0];
  }

  function evalHavingNode(node, bucketRows, objectDef) {
    if (node.kind === 'logical') {
      var l = evalHavingNode(node.left, bucketRows, objectDef);
      var r = evalHavingNode(node.right, bucketRows, objectDef);
      return { pass: node.op === 'AND' ? (l.pass && r.pass) : (l.pass || r.pass), reason: l.reason + ' ' + node.op + ' ' + r.reason };
    }
    if (node.kind === 'compare') {
      var val;
      if (node.lhs.kind === 'func' && AGG_FUNCS.has(node.lhs.fn)) {
        val = computeAggregate(node.lhs.fn, node.lhs.arg, bucketRows, objectDef);
      } else {
        val = bucketRows.length ? resolveFieldPath(bucketRows[0], objectDef, node.lhs.name) : null;
      }
      var rhs = node.rhs.value;
      var ok = false;
      if (node.op === '=') ok = valuesEqual(val, rhs);
      else if (node.op === '!=') ok = !valuesEqual(val, rhs);
      else if (val !== null) {
        if (node.op === '<') ok = val < rhs;
        else if (node.op === '<=') ok = val <= rhs;
        else if (node.op === '>') ok = val > rhs;
        else if (node.op === '>=') ok = val >= rhs;
      }
      return { pass: ok, reason: (node.lhs.fn || node.lhs.name) + '=' + formatVal(val) + ' ' + node.op + ' ' + formatVal(rhs) };
    }
    return { pass: true, reason: 'OK' };
  }

  function runChildSubquery(parentRec, parentObjDef, subAst) {
    var relDef = findRelDef(parentObjDef.childRelationships, subAst.from);
    if (!relDef) {
      throw new Error('Unknown child relationship "' + subAst.from + '" on ' + parentObjDef.apiName + '.');
    }
    var childObjDef = DB.getObject(relDef.childObject);
    var matchingChildren = [];
    for (var i = 0; i < childObjDef.records.length; i++) {
      var cRec = childObjDef.records[i];
      if (!subAst.allRows && cRec.IsDeleted) continue;
      if (DB.getField(cRec, relDef.childField) !== parentRec.Id) continue;
      if (subAst.where) {
        var v = evalCondition(subAst.where, cRec, childObjDef, {});
        if (!v.pass) continue;
      }
      matchingChildren.push(cRec);
    }

    if (subAst.orderBy && subAst.orderBy.length) {
      matchingChildren.sort(function (a, b) {
        var spec = subAst.orderBy[0];
        var av = evalScalarExpr(a, childObjDef, spec.expr);
        var bv = evalScalarExpr(b, childObjDef, spec.expr);
        if (av === bv) return 0;
        if (av === null) return -1;
        if (bv === null) return 1;
        return spec.dir === 'ASC' ? (av < bv ? -1 : 1) : (av > bv ? -1 : 1);
      });
    }
    if (subAst.limit !== null) {
      matchingChildren = matchingChildren.slice(0, subAst.limit);
    }

    var projected = [];
    for (var j = 0; j < matchingChildren.length; j++) {
      var item = {};
      for (var k = 0; k < subAst.select.length; k++) {
        var s = subAst.select[k];
        item[s.name] = evalScalarExpr(matchingChildren[j], childObjDef, s);
      }
      projected.push(item);
    }
    return { __isSubqueryResult: true, relation: subAst.from, records: projected };
  }

  function evalTypeof(record, objDef, typeofNode) {
    var relDef = findRelDef(objDef.parentRelationships, typeofNode.relation);
    if (!relDef) return null;
    var fk = DB.getField(record, relDef.field);
    if (!fk) return null;
    var found = DB.findRecordById(fk, relDef.target);
    if (!found) return null;

    var chosenFields = typeofNode.elseFields;
    for (var i = 0; i < typeofNode.branches.length; i++) {
      if (typeofNode.branches[i].objectName.toLowerCase() === found.objectName.toLowerCase()) {
        chosenFields = typeofNode.branches[i].fields;
        break;
      }
    }
    var parts = ['[' + found.objectName + ']'];
    for (var f = 0; f < chosenFields.length; f++) {
      var val = DB.getField(found.record, chosenFields[f]);
      parts.push(chosenFields[f] + '=' + (val === null || val === undefined ? 'NULL' : val));
    }
    return parts.join(' · ');
  }

  /* Universal lenient word-by-word explainer (works for ALL SOQL + Apex-wrapped queries!) */
  function explainAnyQuery(rawQuery) {
    var clean = String(rawQuery || '')
      .replace(/\/\/[^\n]*/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .trim();
    if (!clean) return [];

    // Try standard tokenizer + explainer first when it's pure SOQL
    if (/^SELECT\b/i.test(clean)) {
      try {
        var toks = tokenize(clean.replace(/;+$/, ''));
        var fromMatch = /\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i.exec(clean);
        return buildWordExplanations(toks, fromMatch ? fromMatch[1] : null);
      } catch (e) { /* fall through to lenient explainer */ }
    }

    // Lenient scanner for Apex + extended SOQL clauses (USING SCOPE, DATA CATEGORY, :binds, etc.)
    var items = [];
    var seen = new Set();
    var rx = /'[^']*'|:[A-Za-z_][A-Za-z0-9_.]*|[A-Za-z_][A-Za-z0-9_.]*(?:<\s*[A-Za-z0-9_,\s]+\s*>)?(?::\d+)?|!=|<=|>=|<>|=>|[=<>(),\[\]{}]/g;
    var apexTypes = {
      'LIST': 'Apex ordered collection holding 0, 1, or many returned records safely.',
      'SET': 'Apex unordered collection of unique values (no duplicates — ideal for IDs!).',
      'MAP': 'Apex key-value dictionary (e.g., Map<Id, Account>) for instant O(1) lookups.',
      'INTEGER': 'Whole-number data type in Apex (returned directly by SELECT COUNT()).',
      'DECIMAL': 'High-precision currency/number type in Apex.',
      'STRING': 'Text variable type in Apex.',
      'ACCOUNT': 'Account sObject type representing a single company record.',
      'CONTACT': 'Contact sObject type representing a single person record.',
      'OPPORTUNITY': 'Opportunity sObject type representing a single sales deal.',
      'AGGREGATERESULT': 'Special Apex container returned by GROUP BY / SUM / AVG / COUNT(field) queries.',
      'DATABASE.QUERYWITHBINDS': 'Modern injection-safe Apex method that executes a dynamic SOQL string using a bind Map.',
      'SECURITY.STRIPINACCESSIBLE': 'Apex helper that silently strips fields the user lacks FLS permission to read instead of throwing.',
      'ACCESSLEVEL.USER_MODE': 'Enforces CRUD, FLS, and Sharing Rules on dynamic SOQL.',
      'FOR': 'Apex loop keyword (a SOQL For Loop streams 200 records at a time to protect Heap memory!).',
      'NEW': 'Creates a new Apex collection/object instance.',
      'UPDATE': 'Apex DML statement that saves modified records back to the Salesforce database.'
    };
    var extraHints = {
      'SELECT': 'Starts the query and names which columns (fields) to fetch.',
      'FROM': 'Names the source Salesforce object (table).',
      'WHERE': 'Filters rows — only rows evaluating to TRUE survive.',
      'AND': 'Logical AND — BOTH left and right conditions must be TRUE.',
      'OR': 'Logical OR — AT LEAST ONE condition must be TRUE.',
      'NOT': 'Logical NOT — flips TRUE to FALSE and FALSE to TRUE.',
      'IN': 'Passes if the field matches ANY item in the list or subquery.',
      'LIKE': 'Text pattern search (% = 0+ chars, _ = exactly 1 char).',
      'INCLUDES': 'Multi-select picklist match (; = AND, , = OR).',
      'EXCLUDES': 'Multi-select picklist exclusion.',
      'GROUP': 'Starts GROUP BY (sorts rows into labeled summary buckets).',
      'BY': 'Completes GROUP BY or ORDER BY.',
      'HAVING': 'Filters grouped buckets AFTER aggregates (COUNT, SUM, AVG) run.',
      'ROLLUP': 'Automatically adds hierarchical subtotal rows + a grand total row.',
      'CUBE': 'Adds ALL cross-tab subtotal combinations + a grand total row.',
      'GROUPING': 'Returns 1 if a column is NULL because it is a subtotal row, or 0 for real data.',
      'ORDER': 'Starts sorting (ORDER BY).',
      'ASC': 'Sort Ascending (A→Z, smallest→largest, oldest→newest).',
      'DESC': 'Sort Descending (Z→A, largest→smallest, newest→oldest).',
      'NULLS': 'Controls placement of blank (NULL) rows during sorting.',
      'FIRST': 'Puts NULL rows at the top (Salesforce default!).',
      'LAST': 'Puts NULL rows at the bottom (best for Top-N leaderboards!).',
      'LIMIT': 'Caps maximum number of returned rows.',
      'OFFSET': 'Skips the first M rows (max 2,000 in Salesforce).',
      'USING': 'Introduces USING SCOPE (ownership filter like MINE or EVERYTHING).',
      'SCOPE': 'Sets the List View ownership window (MINE, TEAM, EVERYTHING, etc.).',
      'MINE': 'Scope value: only records owned by the logged-in user.',
      'MY_TEAM_TERRITORY': 'Scope value: records in the user\'s territory and sub-territories.',
      'EVERYTHING': 'Scope value: all records visible to the user via sharing.',
      'WITH': 'Introduces a security mode (USER_MODE) or Knowledge DATA CATEGORY filter.',
      'DATA': 'Paired with WITH DATA CATEGORY to filter Knowledge articles.',
      'CATEGORY': 'Filters Salesforce Knowledge records by category hierarchy.',
      'AT': 'Matches Knowledge articles tagged at this exact category node.',
      'BELOW': 'Matches this category node AND all child sub-categories underneath it.',
      'ABOVE': 'Matches this category node AND all parent categories above it.',
      'ABOVE_OR_BELOW': 'Matches the entire vertical category branch (parents + node + children).',
      'USER_MODE': 'Enforces Object CRUD, Field-Level Security (FLS), and Sharing Rules everywhere.',
      'SECURITY_ENFORCED': 'Legacy FLS/CRUD enforcement on SELECT/FROM.',
      'SYSTEM_MODE': 'Explicitly runs with full system visibility (bypasses FLS/CRUD/sharing).',
      'TYPEOF': 'Polymorphic switchboard picking fields dynamically based on the linked object type.',
      'WHEN': 'Matches one target object type inside TYPEOF.',
      'THEN': 'Lists the fields to return for that matched WHEN object.',
      'ELSE': 'Fallback fields when no WHEN object matches.',
      'END': 'Closes the TYPEOF block.',
      'ALL': 'Used in ALL ROWS (show Recycle Bin) or FIELDS(ALL).',
      'ROWS': 'Paired with ALL to include soft-deleted & archived records.',
      'DISTANCE': 'Calculates straight-line map distance between a Geolocation field and GPS point.',
      'GEOLOCATION': 'Creates a (latitude, longitude) GPS target point for DISTANCE().',
      'CONVERTTIMEZONE': 'Shifts a UTC DateTime into the running user\'s local time zone before grouping.',
      'TOLABEL': 'Translates a picklist API value into the current user\'s language label.',
      'CONVERTCURRENCY': 'Converts multi-currency amounts into the running user\'s default currency.',
      'FORMAT': 'Formats numbers, currencies, or dates into the user\'s locale string.'
    };

    var m;
    while ((m = rx.exec(clean)) !== null) {
      var raw = m[0];
      var upper = raw.toUpperCase();
      var baseUpper = upper.split('<')[0];
      if (raw === ',' || raw === '(' || raw === ')' || raw === '[' || raw === ']' || raw === '{' || raw === '}') continue;
      var dedupKey = upper;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      if (raw[0] === "'") {
        items.push({ raw: raw, cls: 'tok-val', role: 'Text Literal', meaning: 'Fixed text string wrapped in mandatory single quotes.' });
      } else if (raw[0] === ':') {
        items.push({ raw: raw, cls: 'tok-apex', role: 'Apex Bind Variable', meaning: 'Injects the Apex variable "' + raw.slice(1) + '" safely into SOQL (100% immune to SOQL injection!).' });
      } else if (extraHints[upper]) {
        var isOp = (upper === 'AND' || upper === 'OR' || upper === 'NOT' || upper === 'IN' || upper === 'LIKE' || upper === 'INCLUDES' || upper === 'EXCLUDES' || upper === 'AT' || upper === 'BELOW' || upper === 'ABOVE' || upper === 'ABOVE_OR_BELOW');
        var isFn = (upper === 'DISTANCE' || upper === 'GEOLOCATION' || upper === 'CONVERTTIMEZONE' || upper === 'TOLABEL' || upper === 'CONVERTCURRENCY' || upper === 'FORMAT' || upper === 'GROUPING');
        items.push({ raw: raw, cls: isFn ? 'tok-fn' : (isOp ? 'tok-op' : 'tok-kw'), role: isFn ? 'Function' : (isOp ? 'Operator' : 'Keyword'), meaning: extraHints[upper] });
      } else if (apexTypes[upper] || apexTypes[baseUpper]) {
        items.push({ raw: raw, cls: 'tok-apex', role: 'Apex Construct', meaning: apexTypes[upper] || apexTypes[baseUpper] });
      } else if (/^(=|!=|<>|<|<=|>|>=|=>)$/.test(raw)) {
        items.push({ raw: raw, cls: 'tok-op', role: 'Operator', meaning: raw === '=>' ? 'Maps a key name to its value inside an Apex Map.' : 'Comparison or assignment operator.' });
      } else if (isDateLiteral(raw)) {
        items.push({ raw: raw, cls: 'tok-val', role: 'Date Literal', meaning: 'Dynamic relative calendar window (no quotes!).' });
      } else if (raw.indexOf('.') !== -1) {
        items.push({ raw: raw, cls: 'tok-rel', role: 'Dot Path', meaning: 'Accesses a parent object field or method via dot notation.' });
      } else if (/__r$/i.test(raw)) {
        items.push({ raw: raw, cls: 'tok-rel', role: 'Custom Relationship', meaning: 'Custom relationship bridge ending in __r.' });
      } else if (/__c$/i.test(raw)) {
        items.push({ raw: raw, cls: 'tok-obj', role: 'Custom Object / Field', meaning: 'Custom Salesforce object or field ending in __c.' });
      } else if (FUNCTIONS.has(upper)) {
        items.push({ raw: raw, cls: 'tok-fn', role: 'SOQL Function', meaning: 'Built-in SOQL function ' + raw + '(...).' });
      } else if (/^(true|false|null)$/i.test(raw)) {
        items.push({ raw: raw, cls: 'tok-val', role: 'Literal', meaning: upper === 'NULL' ? 'Empty / missing database cell.' : 'Unquoted boolean checkbox value.' });
      } else {
        items.push({ raw: raw, cls: 'tok-fld', role: 'Identifier / Field', meaning: 'Field API name, object name, alias, or Apex variable name.' });
      }
    }
    return items;
  }

  /* Public API */
  function runSOQL(queryString) {
    var trimmed = String(queryString || '').trim().replace(/;+$/, '');
    if (!trimmed) throw new Error('Please enter a SOQL query.');
    var tokens = tokenize(trimmed);
    var parser = new Parser(tokens);
    var ast = parser.parseQuery();
    var result = executeAst(ast);
    result.tokens = buildWordExplanations(tokens, ast.from);
    return result;
  }

  var Engine = { run: runSOQL, tokenize: tokenize, explainAnyQuery: explainAnyQuery };
  global.SOQLEngine = Engine;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Engine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
