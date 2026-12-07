import type {
  AnalyticsOverview,
  DailyCostPoint,
  ModelPricing,
  Project,
  ProjectCostSummary,
  ProjectDetailAnalytics,
  ProjectMemberAnalytics,
  ProjectMemberRecord,
  ProjectModelAnalytics,
  User,
} from "../types.ts";

export interface UsageBucket {
  project_id: string | null;
  user_id: string;
  model: string;
  day: string; // YYYY-MM-DD (UTC)
  requests: number;
  success_requests: number;
  error_requests: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost_usd: number;
  total_latency_ms: number;
  secrets_masked: number;
}

export function roundMoney(val: number): number {
  return Math.round(val * 1_000_000) / 1_000_000;
}

export function roundPct(val: number): number {
  return Math.round(val * 10) / 10;
}

export function utcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function computeEffectiveCostUsd(
  log: { cost_usd: number; prompt_tokens: number; completion_tokens: number; model: string },
  pricingMap: ReadonlyMap<string, ModelPricing>,
): number {
  if (Number.isFinite(log.cost_usd) && log.cost_usd > 0) {
    return log.cost_usd;
  }
  const rate = pricingMap.get(log.model);
  if (!rate) return 0;
  return (
    (Math.max(0, log.prompt_tokens) / 1_000_000) * rate.input_cost_per_1m +
    (Math.max(0, log.completion_tokens) / 1_000_000) * rate.output_cost_per_1m
  );
}

export function isSuccessStatus(status: string): boolean {
  const s = status.toLowerCase();
  return s === "success" || s === "ok";
}

function buildDailySeries(buckets: UsageBucket[], days: number, now: Date): DailyCostPoint[] {
  const byDay = new Map<string, DailyCostPoint>();

  if (days > 0) {
    const span = Math.min(days, 90);
    for (let i = span - 1; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86_400_000);
      const key = utcDayKey(d);
      byDay.set(key, { day: key, requests: 0, tokens: 0, cost_usd: 0, errors: 0 });
    }
  }

  for (const b of buckets) {
    let pt = byDay.get(b.day);
    if (!pt) {
      if (days > 0) continue;
      pt = { day: b.day, requests: 0, tokens: 0, cost_usd: 0, errors: 0 };
      byDay.set(b.day, pt);
    }
    pt.requests += b.requests;
    pt.tokens += b.total_tokens;
    pt.cost_usd = roundMoney(pt.cost_usd + b.cost_usd);
    pt.errors += b.error_requests;
  }

  return Array.from(byDay.values()).sort((a, b) => a.day.localeCompare(b.day));
}

function buildModelBreakdown(buckets: UsageBucket[]): ProjectModelAnalytics[] {
  const byModel = new Map<
    string,
    {
      requests: number;
      success_requests: number;
      prompt_tokens: number;
      completion_tokens: number;
      total_tokens: number;
      cost_usd: number;
      total_latency_ms: number;
    }
  >();

  let totalCost = 0;
  for (const b of buckets) {
    totalCost += b.cost_usd;
    const cur = byModel.get(b.model) ?? {
      requests: 0,
      success_requests: 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      cost_usd: 0,
      total_latency_ms: 0,
    };
    cur.requests += b.requests;
    cur.success_requests += b.success_requests;
    cur.prompt_tokens += b.prompt_tokens;
    cur.completion_tokens += b.completion_tokens;
    cur.total_tokens += b.total_tokens;
    cur.cost_usd += b.cost_usd;
    cur.total_latency_ms += b.total_latency_ms;
    byModel.set(b.model, cur);
  }

  return Array.from(byModel.entries())
    .map(([model, agg]) => ({
      model,
      requests: agg.requests,
      prompt_tokens: agg.prompt_tokens,
      completion_tokens: agg.completion_tokens,
      total_tokens: agg.total_tokens,
      cost_usd: roundMoney(agg.cost_usd),
      cost_share_pct: totalCost > 0 ? roundPct((agg.cost_usd / totalCost) * 100) : 0,
      avg_latency_ms: agg.requests > 0 ? Math.round(agg.total_latency_ms / agg.requests) : 0,
      success_rate: agg.requests > 0 ? roundPct((agg.success_requests / agg.requests) * 100) : 100,
    }))
    .sort((a, b) => b.cost_usd - a.cost_usd || b.requests - a.requests || a.model.localeCompare(b.model));
}

export function buildProjectCostSummary(params: {
  project: Project;
  usersById: ReadonlyMap<string, User>;
  memberRecords: ProjectMemberRecord[];
  buckets: UsageBucket[];
}): ProjectCostSummary {
  const { project, usersById, memberRecords, buckets } = params;
  const manager = project.manager_user_id ? usersById.get(project.manager_user_id) ?? null : null;

  const memberIds = new Set<string>();
  if (project.manager_user_id && usersById.has(project.manager_user_id)) {
    memberIds.add(project.manager_user_id);
  }
  for (const rec of memberRecords) {
    if (rec.project_id === project.id && usersById.has(rec.user_id)) {
      memberIds.add(rec.user_id);
    }
  }

  let activeMembers = 0;
  for (const uid of memberIds) {
    if (usersById.get(uid)?.status === "active") activeMembers++;
  }

  let requests = 0;
  let successRequests = 0;
  let errorRequests = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let costUsd = 0;
  let totalLatency = 0;
  let secretsMasked = 0;

  for (const b of buckets) {
    if (b.project_id !== project.id) continue;
    requests += b.requests;
    successRequests += b.success_requests;
    errorRequests += b.error_requests;
    promptTokens += b.prompt_tokens;
    completionTokens += b.completion_tokens;
    totalTokens += b.total_tokens;
    costUsd += b.cost_usd;
    totalLatency += b.total_latency_ms;
    secretsMasked += b.secrets_masked;
  }

  const roundedCost = roundMoney(costUsd);
  const budgetPct =
    project.budget_usd !== null && project.budget_usd > 0
      ? roundPct((roundedCost / project.budget_usd) * 100)
      : null;

  return {
    id: project.id,
    code: project.code,
    name: project.name,
    description: project.description,
    status: project.status,
    manager_user_id: project.manager_user_id,
    manager_name: manager?.name ?? null,
    manager_email: manager?.email ?? null,
    budget_usd: project.budget_usd,
    allowed_models: [...project.allowed_models],
    member_count: memberIds.size,
    active_member_count: activeMembers,
    requests,
    success_requests: successRequests,
    error_requests: errorRequests,
    success_rate: requests > 0 ? roundPct((successRequests / requests) * 100) : 100,
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: totalTokens,
    cost_usd: roundedCost,
    budget_utilization_pct: budgetPct,
    avg_latency_ms: requests > 0 ? Math.round(totalLatency / requests) : 0,
    avg_cost_per_request: requests > 0 ? roundMoney(roundedCost / requests) : 0,
    avg_tokens_per_request: requests > 0 ? Math.round(totalTokens / requests) : 0,
    secrets_masked: secretsMasked,
    created_at: project.created_at.toISOString(),
    updated_at: project.updated_at.toISOString(),
  };
}

export function buildProjectDetailAnalytics(params: {
  project: Project;
  usersById: ReadonlyMap<string, User>;
  memberRecords: ProjectMemberRecord[];
  buckets: UsageBucket[];
  days: number;
  now: Date;
}): ProjectDetailAnalytics {
  const { project, usersById, memberRecords, buckets, days, now } = params;
  const projectBuckets = buckets.filter((b) => b.project_id === project.id);
  const summary = buildProjectCostSummary({ project, usersById, memberRecords, buckets: projectBuckets });

  const joinedAtByUser = new Map<string, Date>();
  for (const rec of memberRecords) {
    if (rec.project_id === project.id) {
      joinedAtByUser.set(rec.user_id, rec.joined_at);
    }
  }

  const allUserIds = new Set<string>(joinedAtByUser.keys());
  if (project.manager_user_id && usersById.has(project.manager_user_id)) {
    allUserIds.add(project.manager_user_id);
  }
  for (const b of projectBuckets) {
    allUserIds.add(b.user_id);
  }

  const usageByUser = new Map<
    string,
    {
      requests: number;
      success_requests: number;
      error_requests: number;
      prompt_tokens: number;
      completion_tokens: number;
      total_tokens: number;
      cost_usd: number;
      total_latency_ms: number;
      secrets_masked: number;
    }
  >();

  for (const b of projectBuckets) {
    const cur = usageByUser.get(b.user_id) ?? {
      requests: 0,
      success_requests: 0,
      error_requests: 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      cost_usd: 0,
      total_latency_ms: 0,
      secrets_masked: 0,
    };
    cur.requests += b.requests;
    cur.success_requests += b.success_requests;
    cur.error_requests += b.error_requests;
    cur.prompt_tokens += b.prompt_tokens;
    cur.completion_tokens += b.completion_tokens;
    cur.total_tokens += b.total_tokens;
    cur.cost_usd += b.cost_usd;
    cur.total_latency_ms += b.total_latency_ms;
    cur.secrets_masked += b.secrets_masked;
    usageByUser.set(b.user_id, cur);
  }

  const members: ProjectMemberAnalytics[] = [];
  for (const uid of allUserIds) {
    const user = usersById.get(uid);
    const agg = usageByUser.get(uid) ?? {
      requests: 0,
      success_requests: 0,
      error_requests: 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      cost_usd: 0,
      total_latency_ms: 0,
      secrets_masked: 0,
    };
    const costUsd = roundMoney(agg.cost_usd);
    const joinedAt = joinedAtByUser.get(uid) ?? (project.manager_user_id === uid ? project.created_at : null);

    members.push({
      user_id: uid,
      name: user?.name ?? uid,
      email: user?.email ?? uid,
      role: user?.role ?? "user",
      status: user?.status ?? "disabled",
      is_manager: project.manager_user_id === uid,
      is_default_project: user?.default_project_id === project.id,
      joined_at: joinedAt ? joinedAt.toISOString() : null,
      requests: agg.requests,
      success_requests: agg.success_requests,
      error_requests: agg.error_requests,
      success_rate: agg.requests > 0 ? roundPct((agg.success_requests / agg.requests) * 100) : 100,
      prompt_tokens: agg.prompt_tokens,
      completion_tokens: agg.completion_tokens,
      total_tokens: agg.total_tokens,
      cost_usd: costUsd,
      cost_share_pct: summary.cost_usd > 0 ? roundPct((costUsd / summary.cost_usd) * 100) : 0,
      avg_latency_ms: agg.requests > 0 ? Math.round(agg.total_latency_ms / agg.requests) : 0,
      avg_cost_per_request: agg.requests > 0 ? roundMoney(costUsd / agg.requests) : 0,
      secrets_masked: agg.secrets_masked,
    });
  }

  members.sort(
    (a, b) =>
      (a.is_manager === b.is_manager ? 0 : a.is_manager ? -1 : 1) ||
      b.cost_usd - a.cost_usd ||
      b.requests - a.requests ||
      a.name.localeCompare(b.name),
  );

  return {
    project: summary,
    days,
    members,
    models: buildModelBreakdown(projectBuckets),
    daily: buildDailySeries(projectBuckets, days, now),
  };
}

export function buildAnalyticsOverview(params: {
  projects: Project[];
  usersById: ReadonlyMap<string, User>;
  memberRecords: ProjectMemberRecord[];
  buckets: UsageBucket[];
  managerUserId?: string;
  days: number;
  now: Date;
}): AnalyticsOverview {
  const { usersById, memberRecords, days, now, managerUserId } = params;
  const scopedProjects = managerUserId
    ? params.projects.filter((p) => p.manager_user_id === managerUserId)
    : params.projects;
  const scopedProjectIds = new Set(scopedProjects.map((p) => p.id));

  const scopedBuckets = managerUserId
    ? params.buckets.filter((b) => b.project_id !== null && scopedProjectIds.has(b.project_id))
    : params.buckets;

  const projectSummaries = scopedProjects
    .map((project) => buildProjectCostSummary({ project, usersById, memberRecords, buckets: scopedBuckets }))
    .sort((a, b) => b.cost_usd - a.cost_usd || b.requests - a.requests || a.name.localeCompare(b.name));

  let totalBudget = 0;
  let activeProjects = 0;
  for (const p of scopedProjects) {
    if (p.status === "active") {
      activeProjects++;
      if (p.budget_usd !== null) totalBudget += p.budget_usd;
    }
  }

  let totalRequests = 0;
  let successRequests = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let totalCost = 0;
  let unassignedCost = 0;
  let totalLatency = 0;
  let totalSecretsMasked = 0;

  for (const b of scopedBuckets) {
    totalRequests += b.requests;
    successRequests += b.success_requests;
    promptTokens += b.prompt_tokens;
    completionTokens += b.completion_tokens;
    totalTokens += b.total_tokens;
    totalCost += b.cost_usd;
    if (!b.project_id || !scopedProjectIds.has(b.project_id)) {
      unassignedCost += b.cost_usd;
    }
    totalLatency += b.total_latency_ms;
    totalSecretsMasked += b.secrets_masked;
  }

  const roundedTotalCost = roundMoney(totalCost);

  return {
    days,
    scope: managerUserId ? "manager" : "global",
    total_projects: scopedProjects.length,
    active_projects: activeProjects,
    total_budget_usd: roundMoney(totalBudget),
    total_cost_usd: roundedTotalCost,
    unassigned_cost_usd: roundMoney(unassignedCost),
    total_requests: totalRequests,
    success_rate: totalRequests > 0 ? roundPct((successRequests / totalRequests) * 100) : 100,
    total_tokens: totalTokens,
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    avg_latency_ms: totalRequests > 0 ? Math.round(totalLatency / totalRequests) : 0,
    avg_cost_per_request: totalRequests > 0 ? roundMoney(roundedTotalCost / totalRequests) : 0,
    total_secrets_masked: totalSecretsMasked,
    projects: projectSummaries,
    models: buildModelBreakdown(scopedBuckets),
    daily: buildDailySeries(scopedBuckets, days, now),
  };
}
