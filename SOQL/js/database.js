/* ==========================================================================
   SOQL Visual Mastery — NovaTech CRM Sample Database
   One consistent, realistic Salesforce org used across EVERY chapter and
   the interactive Visual Playground.
   Reference "TODAY" date for deterministic Date Literal demos: 2026-06-15
   ========================================================================== */

(function (global) {
  'use strict';

  var REFERENCE_TODAY = '2026-06-15';

  var DB = {
    referenceDate: REFERENCE_TODAY,
    objects: {
      Account: {
        label: 'Account (Companies)',
        apiName: 'Account',
        isCustom: false,
        idPrefix: '001',
        description: 'Stores companies and organizations we do business with. Parent of Contacts, Opportunities, Cases, and custom Projects.',
        fields: [
          { name: 'Id', type: 'ID (PK)', desc: 'Unique Salesforce 18-char (shortened here for clarity) Primary Key starting with 001.' },
          { name: 'Name', type: 'Text', desc: 'Company name.' },
          { name: 'Industry', type: 'Picklist', desc: 'Business sector (Technology, Finance, Healthcare, Energy, Retail, Food).' },
          { name: 'AnnualRevenue', type: 'Currency', desc: 'Yearly revenue in USD. Can be NULL if unknown.' },
          { name: 'Rating', type: 'Picklist', desc: 'Sales warmth: Hot, Warm, Cold, or NULL.' },
          { name: 'BillingCountry', type: 'Text', desc: 'Country where the company headquarters is billed.' },
          { name: 'NumberOfEmployees', type: 'Number', desc: 'Headcount of the company.' },
          { name: 'Type', type: 'Picklist', desc: 'Customer - Direct, Prospect, Partner, etc.' },
          { name: 'ParentId', type: 'Lookup(Account)', desc: 'Self-lookup pointing to a parent headquarters Account, or NULL.' },
          { name: 'OwnerId', type: 'Lookup(User)', desc: 'Sales rep who owns this Account.' },
          { name: 'CreatedDate', type: 'DateTime', desc: 'Timestamp when the record was created (UTC).' },
          { name: 'IsDeleted', type: 'Checkbox', desc: 'true when sitting in the Recycle Bin (hidden unless ALL ROWS is used).' }
        ],
        parentRelationships: {
          Parent: { field: 'ParentId', target: 'Account' },
          Owner: { field: 'OwnerId', target: 'User' }
        },
        childRelationships: {
          Contacts: { childObject: 'Contact', childField: 'AccountId' },
          Opportunities: { childObject: 'Opportunity', childField: 'AccountId' },
          Cases: { childObject: 'Case', childField: 'AccountId' },
          ChildAccounts: { childObject: 'Account', childField: 'ParentId' },
          Projects__r: { childObject: 'Project__c', childField: 'Account__c' }
        },
        records: [
          { Id: '001A01', Name: 'Acme Corp', Industry: 'Technology', AnnualRevenue: 5000000, Rating: 'Hot', BillingCountry: 'USA', NumberOfEmployees: 420, Type: 'Customer - Direct', ParentId: null, OwnerId: '005U01', CreatedDate: '2025-03-10T09:15:00Z', IsDeleted: false },
          { Id: '001A02', Name: 'Globex Inc', Industry: 'Finance', AnnualRevenue: 12000000, Rating: 'Warm', BillingCountry: 'UK', NumberOfEmployees: 950, Type: 'Customer - Direct', ParentId: null, OwnerId: '005U02', CreatedDate: '2025-08-22T14:30:00Z', IsDeleted: false },
          { Id: '001A03', Name: 'Initech Labs', Industry: 'Technology', AnnualRevenue: 1500000, Rating: 'Hot', BillingCountry: 'USA', NumberOfEmployees: 85, Type: 'Prospect', ParentId: null, OwnerId: '005U01', CreatedDate: '2026-01-12T11:00:00Z', IsDeleted: false },
          { Id: '001A04', Name: 'Umbrella Bio', Industry: 'Healthcare', AnnualRevenue: 8500000, Rating: 'Cold', BillingCountry: 'Germany', NumberOfEmployees: 610, Type: 'Customer - Direct', ParentId: null, OwnerId: '005U03', CreatedDate: '2026-02-18T16:45:00Z', IsDeleted: false },
          { Id: '001A05', Name: 'Stark Energy', Industry: 'Energy', AnnualRevenue: 25000000, Rating: 'Hot', BillingCountry: 'USA', NumberOfEmployees: 1800, Type: 'Customer - Direct', ParentId: null, OwnerId: '005U01', CreatedDate: '2026-05-05T08:20:00Z', IsDeleted: false },
          { Id: '001A06', Name: 'Wayne Retail', Industry: 'Retail', AnnualRevenue: null, Rating: null, BillingCountry: 'India', NumberOfEmployees: 140, Type: 'Prospect', ParentId: null, OwnerId: '005U02', CreatedDate: '2026-06-10T10:10:00Z', IsDeleted: false },
          { Id: '001A07', Name: 'Soylent Foods', Industry: 'Food', AnnualRevenue: 900000, Rating: 'Warm', BillingCountry: 'USA', NumberOfEmployees: 55, Type: 'Partner', ParentId: null, OwnerId: '005U03', CreatedDate: '2026-06-14T13:05:00Z', IsDeleted: false },
          { Id: '001A08', Name: 'Acme Europe', Industry: 'Technology', AnnualRevenue: 2200000, Rating: 'Warm', BillingCountry: 'UK', NumberOfEmployees: 160, Type: 'Customer - Direct', ParentId: '001A01', OwnerId: '005U02', CreatedDate: '2026-06-15T07:40:00Z', IsDeleted: false },
          { Id: '001A99', Name: 'OldCo Legacy', Industry: 'Retail', AnnualRevenue: 300000, Rating: 'Cold', BillingCountry: 'USA', NumberOfEmployees: 20, Type: 'Prospect', ParentId: null, OwnerId: '005U03', CreatedDate: '2024-11-01T12:00:00Z', IsDeleted: true }
        ]
      },

      Contact: {
        label: 'Contact (People)',
        apiName: 'Contact',
        isCustom: false,
        idPrefix: '003',
        description: 'Individual people associated with an Account (or orphaned when AccountId is NULL). Includes multi-select picklist Skills__c.',
        fields: [
          { name: 'Id', type: 'ID (PK)', desc: 'Primary Key starting with 003.' },
          { name: 'FirstName', type: 'Text', desc: 'Person first name.' },
          { name: 'LastName', type: 'Text', desc: 'Person last name (required in Salesforce).' },
          { name: 'Name', type: 'Text (Compound)', desc: 'Full name combining FirstName + LastName.' },
          { name: 'Email', type: 'Email', desc: 'Email address (can be NULL).' },
          { name: 'Department', type: 'Text', desc: 'Department such as Engineering, Finance, Sales, Operations.' },
          { name: 'Title', type: 'Text', desc: 'Job title.' },
          { name: 'AccountId', type: 'Lookup(Account)', desc: 'Foreign Key linking to Account.Id (NULL for independent contacts).' },
          { name: 'LeadSource', type: 'Picklist', desc: 'How we met them: Web, Referral, Partner, Event.' },
          { name: 'Skills__c', type: 'Multi-Select Picklist', desc: 'Semicolon-separated skills for INCLUDES / EXCLUDES demos.' },
          { name: 'CreatedDate', type: 'DateTime', desc: 'Creation timestamp.' },
          { name: 'IsDeleted', type: 'Checkbox', desc: 'Recycle Bin flag.' }
        ],
        parentRelationships: {
          Account: { field: 'AccountId', target: 'Account' }
        },
        childRelationships: {
          Cases: { childObject: 'Case', childField: 'ContactId' }
        },
        records: [
          { Id: '003C01', FirstName: 'Aarav', LastName: 'Patel', Name: 'Aarav Patel', Email: 'aarav@acme.com', Department: 'Engineering', Title: 'VP Engineering', AccountId: '001A01', LeadSource: 'Web', Skills__c: 'Apex;SOQL;LWC', CreatedDate: '2025-03-15T10:00:00Z', IsDeleted: false },
          { Id: '003C02', FirstName: 'Maya', LastName: 'Lin', Name: 'Maya Lin', Email: 'maya@acme.com', Department: 'Sales', Title: 'Account Director', AccountId: '001A01', LeadSource: 'Referral', Skills__c: 'SOQL;Flow', CreatedDate: '2025-04-02T11:30:00Z', IsDeleted: false },
          { Id: '003C03', FirstName: 'Liam', LastName: 'OConnor', Name: 'Liam OConnor', Email: 'liam@globex.co.uk', Department: 'Finance', Title: 'CFO', AccountId: '001A02', LeadSource: 'Partner', Skills__c: 'Admin;Reports', CreatedDate: '2025-09-01T09:00:00Z', IsDeleted: false },
          { Id: '003C04', FirstName: 'Sofia', LastName: 'Reyes', Name: 'Sofia Reyes', Email: 'sofia@initech.io', Department: 'Engineering', Title: 'Lead Architect', AccountId: '001A03', LeadSource: 'Web', Skills__c: 'Apex;SOQL;LWC;Flow', CreatedDate: '2026-01-15T15:20:00Z', IsDeleted: false },
          { Id: '003C05', FirstName: 'Lukas', LastName: 'Weber', Name: 'Lukas Weber', Email: 'lukas@umbrella.de', Department: 'Operations', Title: 'Ops Manager', AccountId: '001A04', LeadSource: 'Event', Skills__c: 'Admin', CreatedDate: '2026-02-20T12:10:00Z', IsDeleted: false },
          { Id: '003C06', FirstName: 'Priya', LastName: 'Nair', Name: 'Priya Nair', Email: 'priya@stark.com', Department: 'Engineering', Title: 'Staff Engineer', AccountId: '001A05', LeadSource: 'Referral', Skills__c: 'Apex;LWC', CreatedDate: '2026-05-10T08:45:00Z', IsDeleted: false },
          { Id: '003C07', FirstName: 'Noah', LastName: 'Brooks', Name: 'Noah Brooks', Email: null, Department: 'Sales', Title: 'Sales Rep', AccountId: '001A05', LeadSource: 'Web', Skills__c: 'SOQL', CreatedDate: '2026-06-14T16:00:00Z', IsDeleted: false },
          { Id: '003C08', FirstName: 'Elena', LastName: 'Vance', Name: 'Elena Vance', Email: 'elena@freelance.org', Department: 'Consulting', Title: 'Independent Advisor', AccountId: null, LeadSource: 'Event', Skills__c: 'Apex;SOQL', CreatedDate: '2026-06-15T09:15:00Z', IsDeleted: false },
          { Id: '003C09', FirstName: 'Oliver', LastName: 'Grant', Name: 'Oliver Grant', Email: 'oliver@acme.eu', Department: 'Engineering', Title: 'EU Tech Lead', AccountId: '001A08', LeadSource: 'Partner', Skills__c: null, CreatedDate: '2026-06-15T10:30:00Z', IsDeleted: false },
          { Id: '003C99', FirstName: 'Deleted', LastName: 'Contact', Name: 'Deleted Contact', Email: 'old@legacy.com', Department: 'Sales', Title: 'Former Rep', AccountId: '001A99', LeadSource: 'Web', Skills__c: 'Admin', CreatedDate: '2024-11-05T10:00:00Z', IsDeleted: true }
        ]
      },

      Opportunity: {
        label: 'Opportunity (Sales Deals)',
        apiName: 'Opportunity',
        isCustom: false,
        idPrefix: '006',
        description: 'Revenue deals linked to an Account. Great for aggregates (SUM, AVG, GROUP BY), date literals, and sorting.',
        fields: [
          { name: 'Id', type: 'ID (PK)', desc: 'Primary Key starting with 006.' },
          { name: 'Name', type: 'Text', desc: 'Deal name.' },
          { name: 'AccountId', type: 'Lookup(Account)', desc: 'Foreign Key to Account.Id.' },
          { name: 'StageName', type: 'Picklist', desc: 'Prospecting, Negotiation, Closed Won, Closed Lost.' },
          { name: 'Amount', type: 'Currency', desc: 'Deal monetary value (can be NULL).' },
          { name: 'Probability', type: 'Percent', desc: 'Win likelihood (0–100).' },
          { name: 'CloseDate', type: 'Date', desc: 'Expected or actual close date (YYYY-MM-DD).' },
          { name: 'IsClosed', type: 'Checkbox', desc: 'true if Closed Won or Closed Lost.' },
          { name: 'IsWon', type: 'Checkbox', desc: 'true if Closed Won.' },
          { name: 'CurrencyIsoCode', type: 'Picklist', desc: 'Deal currency (USD, GBP, EUR, INR).' },
          { name: 'OwnerId', type: 'Lookup(User)', desc: 'Deal owner.' },
          { name: 'CreatedDate', type: 'DateTime', desc: 'Creation timestamp.' },
          { name: 'IsDeleted', type: 'Checkbox', desc: 'Recycle Bin flag.' }
        ],
        parentRelationships: {
          Account: { field: 'AccountId', target: 'Account' },
          Owner: { field: 'OwnerId', target: 'User' }
        },
        childRelationships: {},
        records: [
          { Id: '006O01', Name: 'Acme Cloud Upgrade', AccountId: '001A01', StageName: 'Closed Won', Amount: 120000, Probability: 100, CloseDate: '2026-05-20', IsClosed: true, IsWon: true, CurrencyIsoCode: 'USD', OwnerId: '005U01', CreatedDate: '2026-04-01T10:00:00Z', IsDeleted: false },
          { Id: '006O02', Name: 'Acme AI Add-On', AccountId: '001A01', StageName: 'Negotiation', Amount: 85000, Probability: 70, CloseDate: '2026-06-28', IsClosed: false, IsWon: false, CurrencyIsoCode: 'USD', OwnerId: '005U01', CreatedDate: '2026-05-15T11:00:00Z', IsDeleted: false },
          { Id: '006O03', Name: 'Globex Analytics', AccountId: '001A02', StageName: 'Closed Won', Amount: 250000, Probability: 100, CloseDate: '2025-11-10', IsClosed: true, IsWon: true, CurrencyIsoCode: 'GBP', OwnerId: '005U02', CreatedDate: '2025-09-12T13:00:00Z', IsDeleted: false },
          { Id: '006O04', Name: 'Globex Renewal', AccountId: '001A02', StageName: 'Prospecting', Amount: 180000, Probability: 20, CloseDate: '2026-07-18', IsClosed: false, IsWon: false, CurrencyIsoCode: 'GBP', OwnerId: '005U02', CreatedDate: '2026-06-02T09:30:00Z', IsDeleted: false },
          { Id: '006O05', Name: 'Initech Starter', AccountId: '001A03', StageName: 'Closed Lost', Amount: 45000, Probability: 0, CloseDate: '2026-06-14', IsClosed: true, IsWon: false, CurrencyIsoCode: 'USD', OwnerId: '005U01', CreatedDate: '2026-05-01T14:00:00Z', IsDeleted: false },
          { Id: '006O06', Name: 'Umbrella Lab Suite', AccountId: '001A04', StageName: 'Closed Won', Amount: 310000, Probability: 100, CloseDate: '2026-06-15', IsClosed: true, IsWon: true, CurrencyIsoCode: 'EUR', OwnerId: '005U03', CreatedDate: '2026-03-22T15:00:00Z', IsDeleted: false },
          { Id: '006O07', Name: 'Stark Grid Platform', AccountId: '001A05', StageName: 'Negotiation', Amount: 500000, Probability: 80, CloseDate: '2026-06-16', IsClosed: false, IsWon: false, CurrencyIsoCode: 'USD', OwnerId: '005U01', CreatedDate: '2026-05-19T08:00:00Z', IsDeleted: false },
          { Id: '006O08', Name: 'Stark Support Pack', AccountId: '001A05', StageName: 'Closed Won', Amount: 95000, Probability: 100, CloseDate: '2026-06-05', IsClosed: true, IsWon: true, CurrencyIsoCode: 'USD', OwnerId: '005U01', CreatedDate: '2026-05-22T10:15:00Z', IsDeleted: false },
          { Id: '006O09', Name: 'Wayne Discovery Pilot', AccountId: '001A06', StageName: 'Prospecting', Amount: null, Probability: 10, CloseDate: '2027-01-20', IsClosed: false, IsWon: false, CurrencyIsoCode: 'INR', OwnerId: '005U02', CreatedDate: '2026-06-12T12:00:00Z', IsDeleted: false }
        ]
      },

      Case: {
        label: 'Case (Support Tickets)',
        apiName: 'Case',
        isCustom: false,
        idPrefix: '500',
        description: 'Customer support tickets linked to both Account and Contact. OwnerId can be a User OR a Queue (Group).',
        fields: [
          { name: 'Id', type: 'ID (PK)', desc: 'Primary Key starting with 500.' },
          { name: 'CaseNumber', type: 'Auto Number', desc: 'Human-readable ticket number.' },
          { name: 'Subject', type: 'Text', desc: 'Short issue summary.' },
          { name: 'Status', type: 'Picklist', desc: 'New, Working, Escalated, Closed.' },
          { name: 'Priority', type: 'Picklist', desc: 'High, Medium, Low.' },
          { name: 'AccountId', type: 'Lookup(Account)', desc: 'Company reporting the issue.' },
          { name: 'ContactId', type: 'Lookup(Contact)', desc: 'Person who opened the ticket.' },
          { name: 'OwnerId', type: 'Polymorphic(User, Group)', desc: 'User (005) or Queue (00G) handling this Case.' },
          { name: 'Origin', type: 'Picklist', desc: 'Web, Phone, Email.' },
          { name: 'CreatedDate', type: 'DateTime', desc: 'Creation timestamp.' },
          { name: 'IsDeleted', type: 'Checkbox', desc: 'Recycle Bin flag.' }
        ],
        parentRelationships: {
          Account: { field: 'AccountId', target: 'Account' },
          Contact: { field: 'ContactId', target: 'Contact' },
          Owner: { field: 'OwnerId', target: ['User', 'Group'] }
        },
        childRelationships: {},
        records: [
          { Id: '500K01', CaseNumber: '00001001', Subject: 'Login SSO timeout', Status: 'Escalated', Priority: 'High', AccountId: '001A01', ContactId: '003C01', OwnerId: '005U01', Origin: 'Web', CreatedDate: '2026-06-14T09:00:00Z', IsDeleted: false },
          { Id: '500K02', CaseNumber: '00001002', Subject: 'Invoice PDF mismatch', Status: 'Working', Priority: 'Medium', AccountId: '001A02', ContactId: '003C03', OwnerId: '005U02', Origin: 'Email', CreatedDate: '2026-06-12T14:20:00Z', IsDeleted: false },
          { Id: '500K03', CaseNumber: '00001003', Subject: 'API rate limit question', Status: 'New', Priority: 'High', AccountId: '001A08', ContactId: '003C09', OwnerId: '00GQ01', Origin: 'Web', CreatedDate: '2026-06-15T08:15:00Z', IsDeleted: false },
          { Id: '500K04', CaseNumber: '00001004', Subject: 'Password reset help', Status: 'Closed', Priority: 'Low', AccountId: '001A04', ContactId: '003C05', OwnerId: '005U03', Origin: 'Phone', CreatedDate: '2026-05-28T11:10:00Z', IsDeleted: false },
          { Id: '500K05', CaseNumber: '00001005', Subject: 'Dashboard slow loading', Status: 'Working', Priority: 'High', AccountId: '001A05', ContactId: '003C06', OwnerId: '00GQ01', Origin: 'Phone', CreatedDate: '2026-06-15T11:45:00Z', IsDeleted: false },
          { Id: '500K06', CaseNumber: '00001006', Subject: 'Export CSV encoding', Status: 'Closed', Priority: 'Medium', AccountId: '001A01', ContactId: '003C02', OwnerId: '005U01', Origin: 'Email', CreatedDate: '2026-06-01T16:30:00Z', IsDeleted: false }
        ]
      },

      Task: {
        label: 'Task (Activities — Polymorphic)',
        apiName: 'Task',
        isCustom: false,
        idPrefix: '00T',
        description: 'To-do activities with Polymorphic Lookups: WhoId points to Contact OR Lead; WhatId points to Account OR Opportunity.',
        fields: [
          { name: 'Id', type: 'ID (PK)', desc: 'Primary Key starting with 00T.' },
          { name: 'Subject', type: 'Text', desc: 'Activity title.' },
          { name: 'Status', type: 'Picklist', desc: 'Not Started, In Progress, Completed.' },
          { name: 'Priority', type: 'Picklist', desc: 'High, Normal, Low.' },
          { name: 'WhoId', type: 'Polymorphic(Contact, Lead)', desc: 'Person linked to task (003 = Contact, 00Q = Lead).' },
          { name: 'WhatId', type: 'Polymorphic(Account, Opportunity)', desc: 'Record linked to task (001 = Account, 006 = Opportunity).' },
          { name: 'ActivityDate', type: 'Date', desc: 'Due date.' },
          { name: 'OwnerId', type: 'Lookup(User)', desc: 'Assigned user.' },
          { name: 'IsDeleted', type: 'Checkbox', desc: 'Recycle Bin flag.' }
        ],
        parentRelationships: {
          Who: { field: 'WhoId', target: ['Contact', 'Lead'] },
          What: { field: 'WhatId', target: ['Account', 'Opportunity', 'Case'] },
          Owner: { field: 'OwnerId', target: 'User' }
        },
        childRelationships: {},
        records: [
          { Id: '00TT01', Subject: 'Send architecture deck', Status: 'Completed', Priority: 'High', WhoId: '003C01', WhatId: '001A01', ActivityDate: '2026-06-14', OwnerId: '005U01', IsDeleted: false },
          { Id: '00TT02', Subject: 'Review AI contract terms', Status: 'In Progress', Priority: 'High', WhoId: '003C02', WhatId: '006O02', ActivityDate: '2026-06-15', OwnerId: '005U01', IsDeleted: false },
          { Id: '00TT03', Subject: 'Intro call with prospect', Status: 'Not Started', Priority: 'Normal', WhoId: '00QL01', WhatId: null, ActivityDate: '2026-06-16', OwnerId: '005U02', IsDeleted: false },
          { Id: '00TT04', Subject: 'Q3 renewal check-in', Status: 'Not Started', Priority: 'Normal', WhoId: '003C03', WhatId: '006O04', ActivityDate: '2026-06-22', OwnerId: '005U02', IsDeleted: false },
          { Id: '00TT05', Subject: 'Qualify inbound lead', Status: 'In Progress', Priority: 'High', WhoId: '00QL02', WhatId: null, ActivityDate: '2026-06-15', OwnerId: '005U03', IsDeleted: false },
          { Id: '00TT06', Subject: 'Executive sponsor briefing', Status: 'Completed', Priority: 'High', WhoId: '003C06', WhatId: '001A05', ActivityDate: '2026-06-10', OwnerId: '005U01', IsDeleted: false }
        ]
      },

      Lead: {
        label: 'Lead (Prospects)',
        apiName: 'Lead',
        isCustom: false,
        idPrefix: '00Q',
        description: 'Unconverted prospective customers. Includes Location__c coordinates for DISTANCE/GEOLOCATION demos.',
        fields: [
          { name: 'Id', type: 'ID (PK)', desc: 'Primary Key starting with 00Q.' },
          { name: 'Name', type: 'Text', desc: 'Lead full name.' },
          { name: 'Company', type: 'Text', desc: 'Company name.' },
          { name: 'Status', type: 'Picklist', desc: 'Open - Not Contacted, Working - Contacted, Closed - Converted.' },
          { name: 'Rating', type: 'Picklist', desc: 'Hot, Warm, Cold.' },
          { name: 'Email', type: 'Email', desc: 'Lead email.' },
          { name: 'City', type: 'Text', desc: 'City name.' },
          { name: 'Location__Latitude__s', type: 'Number', desc: 'Latitude for geolocation.' },
          { name: 'Location__Longitude__s', type: 'Number', desc: 'Longitude for geolocation.' },
          { name: 'CreatedDate', type: 'DateTime', desc: 'Creation timestamp.' },
          { name: 'IsDeleted', type: 'Checkbox', desc: 'Recycle Bin flag.' }
        ],
        parentRelationships: {},
        childRelationships: {},
        records: [
          { Id: '00QL01', Name: 'Kiran Verma', Company: 'Nimbus AI', Status: 'Working - Contacted', Rating: 'Hot', Email: 'kiran@nimbus.ai', City: 'San Francisco', Location__Latitude__s: 37.7749, Location__Longitude__s: -122.4194, CreatedDate: '2026-06-13T10:00:00Z', IsDeleted: false },
          { Id: '00QL02', Name: 'Hannah Kim', Company: 'Pulse Health', Status: 'Open - Not Contacted', Rating: 'Warm', Email: 'hannah@pulse.io', City: 'Oakland', Location__Latitude__s: 37.8044, Location__Longitude__s: -122.2712, CreatedDate: '2026-06-15T09:00:00Z', IsDeleted: false },
          { Id: '00QL03', Name: 'Mateo Silva', Company: 'Solaris Grid', Status: 'Working - Contacted', Rating: 'Hot', Email: 'mateo@solaris.co', City: 'San Jose', Location__Latitude__s: 37.3382, Location__Longitude__s: -121.8863, CreatedDate: '2026-06-08T14:30:00Z', IsDeleted: false },
          { Id: '00QL04', Name: 'Chloe Martin', Company: 'Atelier Retail', Status: 'Open - Not Contacted', Rating: 'Cold', Email: 'chloe@atelier.fr', City: 'New York', Location__Latitude__s: 40.7128, Location__Longitude__s: -74.0060, CreatedDate: '2026-05-20T12:00:00Z', IsDeleted: false }
        ]
      },

      User: {
        label: 'User (Salesforce Users)',
        apiName: 'User',
        isCustom: false,
        idPrefix: '005',
        description: 'Internal employees who log into Salesforce and own records.',
        fields: [
          { name: 'Id', type: 'ID (PK)', desc: 'Primary Key starting with 005.' },
          { name: 'Name', type: 'Text', desc: 'User full name.' },
          { name: 'Department', type: 'Text', desc: 'Internal team.' },
          { name: 'RoleName__c', type: 'Text', desc: 'Role label.' },
          { name: 'IsActive', type: 'Checkbox', desc: 'Whether the user can log in.' },
          { name: 'IsDeleted', type: 'Checkbox', desc: 'Users are never hard deleted.' }
        ],
        parentRelationships: {},
        childRelationships: {},
        records: [
          { Id: '005U01', Name: 'Rohan Sharma', Department: 'Enterprise Sales', RoleName__c: 'Account Executive', IsActive: true, IsDeleted: false },
          { Id: '005U02', Name: 'Claire Bennett', Department: 'EMEA Sales', RoleName__c: 'Regional Manager', IsActive: true, IsDeleted: false },
          { Id: '005U03', Name: 'David Chen', Department: 'Customer Success', RoleName__c: 'Success Lead', IsActive: true, IsDeleted: false }
        ]
      },

      Group: {
        label: 'Group (Queues)',
        apiName: 'Group',
        isCustom: false,
        idPrefix: '00G',
        description: 'Queues that can own Cases or Leads (used in Polymorphic Owner demos).',
        fields: [
          { name: 'Id', type: 'ID (PK)', desc: 'Primary Key starting with 00G.' },
          { name: 'Name', type: 'Text', desc: 'Queue name.' },
          { name: 'Type', type: 'Picklist', desc: 'Queue or Regular.' },
          { name: 'IsDeleted', type: 'Checkbox', desc: 'Recycle Bin flag.' }
        ],
        parentRelationships: {},
        childRelationships: {},
        records: [
          { Id: '00GQ01', Name: 'Tier 2 Support Queue', Type: 'Queue', IsDeleted: false }
        ]
      },

      Project__c: {
        label: 'Project__c (Custom Object)',
        apiName: 'Project__c',
        isCustom: true,
        idPrefix: 'a01',
        description: 'Custom object (__c) tracking delivery projects for Accounts. Parent of Milestone__c via Master-Detail.',
        fields: [
          { name: 'Id', type: 'ID (PK)', desc: 'Primary Key starting with a01.' },
          { name: 'Name', type: 'Text', desc: 'Project name.' },
          { name: 'Account__c', type: 'Lookup(Account)', desc: 'Custom Lookup field! Use Account__r.Name to read parent fields.' },
          { name: 'Budget__c', type: 'Currency', desc: 'Allocated project budget.' },
          { name: 'Status__c', type: 'Picklist', desc: 'Active, Planning, Completed, On Hold.' },
          { name: 'Tags__c', type: 'Multi-Select Picklist', desc: 'Cloud, Security, AI, Data, Migration.' },
          { name: 'Start_Date__c', type: 'Date', desc: 'Kickoff date.' },
          { name: 'IsDeleted', type: 'Checkbox', desc: 'Recycle Bin flag.' }
        ],
        parentRelationships: {
          Account__r: { field: 'Account__c', target: 'Account' }
        },
        childRelationships: {
          Milestones__r: { childObject: 'Milestone__c', childField: 'Project__c' }
        },
        records: [
          { Id: 'a01P01', Name: 'Acme Cloud Migration', Account__c: '001A01', Budget__c: 150000, Status__c: 'Active', Tags__c: 'Cloud;Migration;Security', Start_Date__c: '2026-04-01', IsDeleted: false },
          { Id: 'a01P02', Name: 'Globex Data Lake', Account__c: '001A02', Budget__c: 280000, Status__c: 'Active', Tags__c: 'Data;AI', Start_Date__c: '2026-05-10', IsDeleted: false },
          { Id: 'a01P03', Name: 'Stark Security Audit', Account__c: '001A05', Budget__c: 95000, Status__c: 'Completed', Tags__c: 'Security', Start_Date__c: '2026-02-01', IsDeleted: false },
          { Id: 'a01P04', Name: 'Initech Prototype', Account__c: '001A03', Budget__c: 40000, Status__c: 'Planning', Tags__c: 'AI;Cloud', Start_Date__c: '2026-06-20', IsDeleted: false }
        ]
      },

      Milestone__c: {
        label: 'Milestone__c (Custom Child)',
        apiName: 'Milestone__c',
        isCustom: true,
        idPrefix: 'a02',
        description: 'Custom child object connected to Project__c via Master-Detail. Child relationship name on Project__c is Milestones__r.',
        fields: [
          { name: 'Id', type: 'ID (PK)', desc: 'Primary Key starting with a02.' },
          { name: 'Name', type: 'Text', desc: 'Milestone deliverable name.' },
          { name: 'Project__c', type: 'Master-Detail(Project__c)', desc: 'Required parent Project. Use Project__r.Name to walk up.' },
          { name: 'Hours__c', type: 'Number', desc: 'Estimated work hours.' },
          { name: 'Is_Completed__c', type: 'Checkbox', desc: 'true when finished.' },
          { name: 'Due_Date__c', type: 'Date', desc: 'Target due date.' },
          { name: 'IsDeleted', type: 'Checkbox', desc: 'Recycle Bin flag.' }
        ],
        parentRelationships: {
          Project__r: { field: 'Project__c', target: 'Project__c' }
        },
        childRelationships: {},
        records: [
          { Id: 'a02M01', Name: 'Schema Discovery', Project__c: 'a01P01', Hours__c: 40, Is_Completed__c: true, Due_Date__c: '2026-04-20', IsDeleted: false },
          { Id: 'a02M02', Name: 'Data Cutover', Project__c: 'a01P01', Hours__c: 85, Is_Completed__c: false, Due_Date__c: '2026-06-30', IsDeleted: false },
          { Id: 'a02M03', Name: 'ETL Pipelines', Project__c: 'a01P02', Hours__c: 120, Is_Completed__c: false, Due_Date__c: '2026-07-15', IsDeleted: false },
          { Id: 'a02M04', Name: 'Penetration Test', Project__c: 'a01P03', Hours__c: 60, Is_Completed__c: true, Due_Date__c: '2026-03-10', IsDeleted: false },
          { Id: 'a02M05', Name: 'Final Sign-Off', Project__c: 'a01P03', Hours__c: 15, Is_Completed__c: true, Due_Date__c: '2026-03-25', IsDeleted: false }
        ]
      }
    }
  };

  /* Helper: Case-insensitive lookup of an object definition */
  DB.getObject = function (objectName) {
    if (!objectName) return null;
    var targetLower = objectName.toLowerCase();
    var keys = Object.keys(DB.objects);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].toLowerCase() === targetLower) {
        return DB.objects[keys[i]];
      }
    }
    return null;
  };

  /* Helper: Find a record by Id across one or more object names */
  DB.findRecordById = function (idValue, targetNames) {
    if (!idValue) return null;
    var targets = Array.isArray(targetNames) ? targetNames : [targetNames];
    for (var t = 0; t < targets.length; t++) {
      var obj = DB.getObject(targets[t]);
      if (!obj) continue;
      for (var r = 0; r < obj.records.length; r++) {
        if (obj.records[r].Id === idValue) {
          return { objectName: obj.apiName, record: obj.records[r] };
        }
      }
    }
    return null;
  };

  /* Helper: Case-insensitive property read on a record */
  DB.getField = function (record, fieldName) {
    if (!record || !fieldName) return undefined;
    if (Object.prototype.hasOwnProperty.call(record, fieldName)) {
      return record[fieldName];
    }
    var targetLower = fieldName.toLowerCase();
    var keys = Object.keys(record);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].toLowerCase() === targetLower) {
        return record[keys[i]];
      }
    }
    return undefined;
  };

  global.NovaTechDB = DB;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = DB;
  }
})(typeof window !== 'undefined' ? window : globalThis);
