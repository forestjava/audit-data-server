// API types shared by the backend and the frontend.

// What the agent sends: see the agent's ObjectModule.bsl. The agent collects the whole base, without a period.
export interface Snapshot {
  schema: string;
  agentVersion: string;
  collectedAt: string; // base time, yyyy-MM-ddTHH:mm:ss
  base: {
    code: string;
    connectionString: string;
    configName: string;
    configTitle: string;
    configVersion: string;
    platformVersion: string;
    computer: string;
    extensions: { name: string; version: string; active: boolean }[];
  };
  organizations: { key: string; name: string; inn: string; kpp: string; deleted: boolean }[];
  indicators: {
    // month: yyyy-MM, org: organization key ("" - no organization)
    documentsByMonth: { section: string; type: string; typeTitle: string; month: string; org: string; total: number; posted: number; unposted: number; deleted: number; manualCorrection: number }[];
    manualOperations: { kind: 'manualEntry' | 'manualCorrection'; type: string; typeTitle: string; month: string; org: string; count: number }[];
    catalogs: Record<string, { total: number; active: number; deleted: number; archived: number }>;
    // non-zero balances at the end of each month
    costAccounts: { month: string; org: string; account: string; debit: number; credit: number }[];
    regulatedReports: { source: string; name: string; periodMonth: string; org: string; count: number }[];
  };
  errors: { indicator: string; object: string; message: string }[];
}

// A row of GET /api/bases: the latest snapshot of a base.
export interface BaseSummary {
  code: string;
  configTitle: string;
  configVersion: string;
  collectedAt: string;
  organizations: { name: string; inn: string }[];
  documents: number; // all documents of the listed types, deletion-marked included
  unposted: number; // not posted and not marked for deletion
}
