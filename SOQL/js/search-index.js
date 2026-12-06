/* ==========================================================================
   SOQL Visual Mastery — Site Navigation & Global Search Reference Index
   ========================================================================== */

(function (global) {
  'use strict';

  var NAV_ITEMS = [
    { group: 'Start Here', file: 'index.html', num: '00', title: 'Course Map & Visual Guide', short: 'Home & Roadmap' },
    { group: 'Core Foundations', file: '01-database-basics.html', num: '01', title: 'Database & Salesforce Basics', short: 'Ch 1: DBMS Basics' },
    { group: 'Core Foundations', file: '02-select-and-from.html', num: '02', title: 'SELECT, FROM & Execution Order', short: 'Ch 2: SELECT & FROM' },
    { group: 'Core Foundations', file: '03-where-and-operators.html', num: '03', title: 'WHERE & Every Filter Operator', short: 'Ch 3: WHERE & Operators' },
    { group: 'Core Foundations', file: '04-sorting-and-slicing.html', num: '04', title: 'ORDER BY, LIMIT, OFFSET & FOR', short: 'Ch 4: Sort & Slice' },
    { group: 'Intermediate Mastery', file: '05-relationships.html', num: '05', title: 'Relationships (Dot & Subqueries)', short: 'Ch 5: Relationships' },
    { group: 'Intermediate Mastery', file: '06-aggregates-and-grouping.html', num: '06', title: 'Aggregates, GROUP BY & HAVING', short: 'Ch 6: Aggregates' },
    { group: 'Intermediate Mastery', file: '07-dates-and-functions.html', num: '07', title: 'Dates, Literals & Functions', short: 'Ch 7: Dates & Functions' },
    { group: 'Advanced & Production', file: '08-advanced-queries.html', num: '08', title: 'Semi-Joins, TYPEOF & Security', short: 'Ch 8: Advanced SOQL' },
    { group: 'Advanced & Production', file: '09-apex-and-performance.html', num: '09', title: 'SOQL in Apex, Limits & Tuning', short: 'Ch 9: Apex & Performance' },
    { group: 'Tools & Reference', file: '10-playground.html', num: 'LAB', title: 'Interactive Visual Playground', short: 'Visual Playground' },
    { group: 'Tools & Reference', file: '11-cheatsheet.html', num: 'REF', title: 'Master Structured Cheat Sheet', short: 'Cheat Sheet' },
    { group: 'Tools & Reference', file: '12-glossary.html', num: 'A-Z', title: 'Zero-Assumption Visual Glossary', short: 'A–Z Glossary' }
  ];

  var SEARCH_INDEX = [
    // Ch 1
    { title: 'What is a Database & sObject?', cat: 'Ch 1 Basics', url: '01-database-basics.html#what-is-db', desc: 'Tables vs sObjects, Rows vs Records, Columns vs Fields explained visually from zero.' },
    { title: 'Data-Type Matrix, Long Text Area & NULL Explained', cat: 'Ch 1 Basics', url: '01-database-basics.html#data-types-null', desc: 'Complete 10-type matrix (Text, Picklist, Multi-Select, Long Text Area, Number, Checkbox NEVER NULL, ISO-8601 Date & DateTime).' },
    { title: 'Primary Key (Id) & Foreign Key (Lookup)', cat: 'Ch 1 Basics', url: '01-database-basics.html#keys-explained', desc: '15 vs 18 character Salesforce IDs, 3-char object prefixes (001, 003, 006), and sticky-note FK arrows.' },
    { title: 'Standard vs Custom Objects (__c & __r)', cat: 'Ch 1 Basics', url: '01-database-basics.html#standard-vs-custom', desc: 'How to read __c (custom field/object) and __r (custom relationship) instantly.' },
    { title: 'SOQL vs SQL vs SOSL', cat: 'Ch 1 Basics', url: '01-database-basics.html#soql-vs-sql-sosl', desc: 'Why SOQL has no SELECT *, no JOIN keyword, and no INSERT/UPDATE/DELETE.' },

    // Ch 2
    { title: 'SELECT & FROM Clause Anatomy', cat: 'Ch 2 SELECT', url: '02-select-and-from.html#basic-anatomy', desc: 'Word-by-word breakdown of your first SOQL queries with Input -> Output tables.' },
    { title: 'Write Order vs Execution Order', cat: 'Ch 2 SELECT', url: '02-select-and-from.html#execution-order', desc: 'Why Salesforce runs FROM and WHERE before SELECT — visual pipeline diagram.' },
    { title: 'Why There Is No SELECT * in SOQL', cat: 'Ch 2 SELECT', url: '02-select-and-from.html#no-select-star', desc: 'Explicit field listing, auto-included Id rule, and FIELDS() preview.' },
    { title: 'System Fields, Aliases & Formatting Rules', cat: 'Ch 2 SELECT', url: '02-select-and-from.html#aliases-formatting', desc: 'Id, CreatedDate, LastModifiedDate, SystemModstamp, table aliases, case sensitivity.' },

    // Ch 3
    { title: 'WHERE Clause & Equals (=) Across All 6 Data Types', cat: 'Ch 3 WHERE', url: '03-where-and-operators.html#op-equals', desc: 'Exact match on Picklist, Currency, Checkbox, ISO Date, ISO DateTime UTC/Offset, and Lookup FK ID.' },
    { title: 'Not Equals (!= / <>) & The NULL Trap', cat: 'Ch 3 WHERE', url: '03-where-and-operators.html#op-not-equals', desc: 'Why Rating != \'Hot\' INCLUDES NULL rows in SOQL, plus <> alias and ISO Date != demos.' },
    { title: 'Less Than (<) Operator (Numbers, Dates, Timestamps, Text)', cat: 'Ch 3 WHERE', url: '03-where-and-operators.html#op-lt', desc: 'Strictly smaller numbers, ISO Dates, ISO UTC DateTimes, and alphabetical text (Name < \'G\').' },
    { title: 'Less Than or Equal (<=) Operator', cat: 'Ch 3 WHERE', url: '03-where-and-operators.html#op-lte', desc: 'Includes exact boundary values on integers, custom numbers, and ISO dates.' },
    { title: 'Greater Than (>) & Timezone-Offset Timestamps (+05:30)', cat: 'Ch 3 WHERE', url: '03-where-and-operators.html#op-gt', desc: 'Strictly larger currency, custom budgets, and ISO DateTime with +05:30 offset converted to UTC.' },
    { title: 'Greater Than or Equal (>=) Operator', cat: 'Ch 3 WHERE', url: '03-where-and-operators.html#op-gte', desc: 'Percent boundary, Record ID range (Id >= \'001A05\'), and zero-match empty set.' },
    { title: 'LIKE Pattern Matching (% and _)', cat: 'Ch 3 WHERE', url: '03-where-and-operators.html#op-like', desc: 'Starts with, ends with, contains, single-character _, and escaping literal \\%.' },
    { title: 'IN & NOT IN (Picklist, IDs, Numbers, Dates & NULL Trap)', cat: 'Ch 3 WHERE', url: '03-where-and-operators.html#op-in-notin', desc: 'Multi-data-type IN/NOT IN demos across Picklist, Primary Key IDs, Numbers, ISO Dates, and NULL rules.' },
    { title: 'INCLUDES & EXCLUDES (= vs INCLUDES Multi-Select Picklist)', cat: 'Ch 3 WHERE', url: '03-where-and-operators.html#op-includes-excludes', desc: 'Semicolon (AND) vs Comma (OR), mixed (A;B, C), EXCLUDES, and exact = vs INCLUDES proof.' },
    { title: 'Logical Operators: AND, OR, NOT & Parentheses', cat: 'Ch 3 WHERE', url: '03-where-and-operators.html#op-logical', desc: 'Operator precedence (AND binds tighter than OR!) with side-by-side output comparison.' },
    { title: 'Handling NULL (= null, != null)', cat: 'Ch 3 WHERE', url: '03-where-and-operators.html#op-null', desc: 'Finding empty fields and orphan Contacts with AccountId = null.' },

    // Ch 4
    { title: 'ORDER BY (ASC, DESC, Multi-Column & Picklist Sort Order)', cat: 'Ch 4 Sort & Slice', url: '04-sorting-and-slicing.html#order-by', desc: 'Sorting text, numbers, dates, Admin Setup picklist order quirk, and checkbox false < true.' },
    { title: 'NULLS FIRST & NULLS LAST', cat: 'Ch 4 Sort & Slice', url: '04-sorting-and-slicing.html#nulls-order', desc: 'Controlling where NULL rows appear (Salesforce defaults to NULLS FIRST!).' },
    { title: 'LIMIT & Top-N Queries', cat: 'Ch 4 Sort & Slice', url: '04-sorting-and-slicing.html#limit-clause', desc: 'Capping output rows, Top-3 deals, and single-record queries.' },
    { title: 'OFFSET & Pagination (2,000 Row Cap)', cat: 'Ch 4 Sort & Slice', url: '04-sorting-and-slicing.html#offset-clause', desc: 'Page 1, Page 2, Page 3 visual slicing + Keyset pagination beyond 2,000.' },
    { title: 'FOR VIEW, FOR REFERENCE & FOR UPDATE', cat: 'Ch 4 Sort & Slice', url: '04-sorting-and-slicing.html#for-clauses', desc: 'Updating Recently Viewed lists and locking records against concurrent Apex updates.' },
    { title: 'ALL ROWS (Recycle Bin & Archived)', cat: 'Ch 4 Sort & Slice', url: '04-sorting-and-slicing.html#all-rows', desc: 'Querying soft-deleted (IsDeleted = true) and archived Task/Event rows.' },

    // Ch 5
    { title: 'Lookup vs Master-Detail Relationships', cat: 'Ch 5 Relationships', url: '05-relationships.html#lookup-vs-md', desc: 'Visual comparison of loose vs tight parent-child links in Salesforce.' },
    { title: 'Child-to-Parent (Dot Notation)', cat: 'Ch 5 Relationships', url: '05-relationships.html#child-to-parent', desc: 'Walking UP with Account.Name, Account__r.Name, and up to 5 levels deep.' },
    { title: 'Parent-to-Child (Nested Subqueries)', cat: 'Ch 5 Relationships', url: '05-relationships.html#parent-to-child', desc: 'Walking DOWN with (SELECT Name FROM Contacts) and custom Milestones__r.' },
    { title: 'Self-Relationships (Account Hierarchy)', cat: 'Ch 5 Relationships', url: '05-relationships.html#self-relationships', desc: 'Parent.Name and ChildAccounts on the same object.' },
    { title: 'Junction Objects (Many-to-Many)', cat: 'Ch 5 Relationships', url: '05-relationships.html#junction-objects', desc: 'Querying across two parents through a bridge junction object.' },

    // Ch 6
    { title: 'COUNT(), COUNT(field) & COUNT_DISTINCT()', cat: 'Ch 6 Aggregates', url: '06-aggregates-and-grouping.html#count-variants', desc: 'Crucial difference between counting all rows vs non-null values vs unique values.' },
    { title: 'SUM(), AVG(), MIN() & MAX()', cat: 'Ch 6 Aggregates', url: '06-aggregates-and-grouping.html#math-aggregates', desc: 'Visual math summaries including how NULLs are skipped in AVG()!' },
    { title: 'GROUP BY & Visual Buckets', cat: 'Ch 6 Aggregates', url: '06-aggregates-and-grouping.html#group-by', desc: 'Single and multi-column bucketing, AggregateResult, and aliases (expr0).' },
    { title: 'HAVING vs WHERE Visual Battle', cat: 'Ch 6 Aggregates', url: '06-aggregates-and-grouping.html#having-clause', desc: 'Filtering raw records BEFORE buckets vs filtering summary buckets AFTER grouping.' },
    { title: 'GROUP BY ROLLUP, CUBE & GROUPING()', cat: 'Ch 6 Aggregates', url: '06-aggregates-and-grouping.html#rollup-cube', desc: 'Automatic hierarchical subtotals, cross-tab totals, and distinguishing subtotal NULLs.' },

    // Ch 7
    { title: 'Date vs DateTime, ISO-8601 & Timezone Offsets (+05:30)', cat: 'Ch 7 Dates', url: '07-dates-and-functions.html#date-formats', desc: 'YYYY-MM-DD vs YYYY-MM-DDTHH:MM:SSZ vs +05:30 offset (no single quotes!).' },
    { title: 'Relative Date Literals, Exact Boundaries & < / <= / > Ranges', cat: 'Ch 7 Dates', url: '07-dates-and-functions.html#date-literals', desc: 'Full start-to-end boundary table plus < THIS_MONTH vs <= THIS_MONTH vs > THIS_MONTH proofs.' },
    { title: 'Date Functions (CALENDAR_YEAR, DAY_ONLY, etc.)', cat: 'Ch 7 Dates', url: '07-dates-and-functions.html#date-functions', desc: 'Extracting year, month, quarter, day, hour, and convertTimezone().' },
    { title: 'FORMAT(), toLabel() & convertCurrency()', cat: 'Ch 7 Dates', url: '07-dates-and-functions.html#formatting-functions', desc: 'Locale formatting, translated picklist labels, and multi-currency conversion.' },
    { title: 'DISTANCE() & GEOLOCATION()', cat: 'Ch 7 Dates', url: '07-dates-and-functions.html#geolocation', desc: 'Finding nearby Leads/Accounts within X miles or kilometers.' },

    // Ch 8
    { title: 'Semi-Joins: WHERE Id IN (SELECT ...)', cat: 'Ch 8 Advanced', url: '08-advanced-queries.html#semi-joins', desc: 'Finding parents that HAVE matching child records without fetching child rows.' },
    { title: 'Anti-Joins: WHERE Id NOT IN (SELECT ...)', cat: 'Ch 8 Advanced', url: '08-advanced-queries.html#anti-joins', desc: 'Finding Accounts with ZERO Opportunities or ZERO Contacts.' },
    { title: 'Polymorphic Lookups & TYPEOF ... WHEN ... END', cat: 'Ch 8 Advanced', url: '08-advanced-queries.html#polymorphic-typeof', desc: 'Querying Task.Who, Task.What, and Case.Owner dynamically by object type.' },
    { title: 'WITH USER_MODE, SECURITY_ENFORCED & SYSTEM_MODE', cat: 'Ch 8 Advanced', url: '08-advanced-queries.html#security-modes', desc: 'Enforcing CRUD, FLS, and Sharing Rules safely in SOQL.' },
    { title: 'USING SCOPE & WITH DATA CATEGORY', cat: 'Ch 8 Advanced', url: '08-advanced-queries.html#scope-datacategory', desc: 'Filtering by ownership scope (MINE, EVERYTHING) and Knowledge categories.' },
    { title: 'FIELDS(ALL), FIELDS(STANDARD), FIELDS(CUSTOM)', cat: 'Ch 8 Advanced', url: '08-advanced-queries.html#fields-function', desc: 'Selecting field groups dynamically and understanding the LIMIT 200 constraint.' },

    // Ch 9
    { title: 'Static SOQL & Return Types in Apex', cat: 'Ch 9 Apex', url: '09-apex-and-performance.html#static-soql', desc: 'List<Account>, single SObject QueryException pitfall, and Map<Id, Account> shortcut.' },
    { title: 'Apex Bind Variables (:var, :idSet)', cat: 'Ch 9 Apex', url: '09-apex-and-performance.html#bind-variables', desc: 'Injecting Apex variables safely into WHERE and LIMIT clauses.' },
    { title: 'Dynamic SOQL & SOQL Injection Prevention', cat: 'Ch 9 Apex', url: '09-apex-and-performance.html#dynamic-soql', desc: 'Database.query, Database.queryWithBinds, and String.escapeSingleQuotes().' },
    { title: 'SOQL For Loops & Heap Optimization', cat: 'Ch 9 Apex', url: '09-apex-and-performance.html#soql-for-loops', desc: 'Streaming 200-record chunks automatically to avoid Heap Size Limit errors.' },
    { title: 'Bulkification & Governor Limits (No SOQL in Loops!)', cat: 'Ch 9 Apex', url: '09-apex-and-performance.html#bulkification-limits', desc: '100 sync / 200 async query limit, 50,000 rows, and collect-IDs-first pattern.' },
    { title: 'Query Plan, Relative Cost, Indexes & Selectivity', cat: 'Ch 9 Apex', url: '09-apex-and-performance.html#selectivity-indexing', desc: 'Real Developer Console Query Plan table, Relative Cost < 1.0, 30%/10% selectivity, and fixing TableScans.' },

    // Tools
    { title: 'Interactive Visual SOQL Playground', cat: 'Interactive Lab', url: '10-playground.html', desc: 'Run live SOQL queries against NovaTech CRM with step-by-step visual trace!' },
    { title: 'Master Structured SOQL Cheat Sheet', cat: 'Quick Reference', url: '11-cheatsheet.html', desc: 'Filterable, printable one-page reference of every clause, operator, literal, and limit.' },
    { title: 'Zero-Assumption A–Z Glossary', cat: 'Dictionary', url: '12-glossary.html', desc: 'Every database, Salesforce, and SOQL word defined in plain English.' }
  ];

  global.SOQLSiteMeta = {
    nav: NAV_ITEMS,
    searchIndex: SEARCH_INDEX
  };
})(typeof window !== 'undefined' ? window : globalThis);
