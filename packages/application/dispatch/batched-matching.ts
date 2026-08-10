/**
 * وُصلة — Batched Bipartite Matching (Hungarian Algorithm)
 * الإسناد المثالي الدُفعي: تجميع الطلبات والسائقين في نافذة زمنية
 * وتطبيق خوارزمية Hungarian لإيجاد الإسناد الأمثل (يقلل زمن الانتظار ~22%)
 *
 * المرجع: القسم 9.2 من الوثيقة الهندسية الموحدة
 */

export interface JobDriverPair {
  jobId: string;
  driverId: string;
  cost: number; // lower = better (ETA + distance + penalty)
}

/**
 * Hungarian Algorithm (Kuhn-Munkres) — O(n³)
 * يحل مشكلة الإسناد الثنائي الأمثل لمصفوفة تكلفة n×n
 */
export function hungarianSolve(costMatrix: number[][]): number[] {
  const n = costMatrix.length;
  if (n === 0) return [];
  const m = costMatrix[0].length;

  // Pad to square matrix if needed
  const size = Math.max(n, m);
  const matrix: number[][] = Array.from({ length: size }, (_, i) =>
    Array.from({ length: size }, (_, j) => (i < n && j < m ? costMatrix[i][j] : 0)),
  );

  const u = new Array(size + 1).fill(0);
  const v = new Array(size + 1).fill(0);
  const p = new Array(size + 1).fill(0);
  const way = new Array(size + 1).fill(0);

  for (let i = 1; i <= size; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(size + 1).fill(Number.POSITIVE_INFINITY);
    const used = new Array(size + 1).fill(false);

    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Number.POSITIVE_INFINITY;
      let j1 = 0;

      for (let j = 1; j <= size; j++) {
        if (!used[j]) {
          const cur = matrix[i0 - 1][j - 1] - u[i0] - v[j];
          if (cur < minv[j]) {
            minv[j] = cur;
            way[j] = j0;
          }
          if (minv[j] < delta) {
            delta = minv[j];
            j1 = j;
          }
        }
      }

      for (let j = 0; j <= size; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);

    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }

  // Extract assignment: p[j] = row assigned to column j
  const assignment = new Array(n).fill(-1);
  for (let j = 1; j <= size; j++) {
    if (p[j] > 0 && p[j] <= n && j <= m) {
      assignment[p[j] - 1] = j - 1;
    }
  }
  return assignment;
}

/**
 * Compute cost between a job and a driver.
 * Lower cost = better match.
 */
export function computeMatchCost(params: {
  etaMinutes: number;
  distanceKm: number;
  driverRating: number;
  acceptanceRate: number;
  isSubscribed: boolean;
  prefersZone: boolean;
  jobPriority: number; // subscription plan priority as secondary factor
}): number {
  const { etaMinutes, distanceKm, driverRating, acceptanceRate, isSubscribed, prefersZone, jobPriority } = params;

  let cost = 0;

  // ETA weight (primary)
  cost += etaMinutes * 1.0;
  // Distance weight
  cost += distanceKm * 0.5;
  // Rating penalty (better rating → lower cost)
  cost -= driverRating * 0.8;
  // Acceptance rate penalty
  cost -= acceptanceRate * 1.5;
  // Subscription bonus (secondary limited weight per directive §9.1)
  if (!isSubscribed) cost += 2.0;
  // Preferred zone bonus
  if (prefersZone) cost -= 1.5;
  // Job priority (subscription plan priority as limited secondary factor)
  cost -= jobPriority * 0.3;

  return Math.max(0, cost);
}

export interface BatchedDispatchResult {
  assignments: JobDriverPair[];
  totalCost: number;
  unassignedJobs: string[];
  strategy: "batched";
}

/**
 * Run batched optimal matching across multiple jobs and drivers.
 *
 * @param jobs Array of jobs with their candidate drivers
 * @param windowMs Batching window (2-5 seconds per directive)
 */
export function runBatchedMatching(
  jobs: Array<{
    jobId: string;
    candidates: Array<{
      driverId: string;
      etaMinutes: number;
      distanceKm: number;
      driverRating: number;
      acceptanceRate: number;
      isSubscribed: boolean;
      prefersZone: boolean;
      jobPriority: number;
    }>;
  }>,
  windowMs = 3000,
): BatchedDispatchResult {
  // Build cost matrix: rows = jobs, cols = unique drivers
  const uniqueDrivers = new Map<string, number>();
  for (const job of jobs) {
    for (const c of job.candidates) {
      if (!uniqueDrivers.has(c.driverId)) {
        uniqueDrivers.set(c.driverId, uniqueDrivers.size);
      }
    }
  }

  const driverIds = Array.from(uniqueDrivers.keys());
  const costMatrix: number[][] = jobs.map((job) => {
    const row = new Array(driverIds.length).fill(1_000_000); // high cost = no match
    for (const c of job.candidates) {
      const col = uniqueDrivers.get(c.driverId);
      if (col === undefined) continue;
      row[col] = computeMatchCost(c);
    }
    return row;
  });

  const assignment = hungarianSolve(costMatrix);

  const assignments: JobDriverPair[] = [];
  const unassignedJobs: string[] = [];

  for (let i = 0; i < jobs.length; i++) {
    const driverCol = assignment[i];
    if (driverCol === -1 || costMatrix[i][driverCol] >= 1_000_000) {
      unassignedJobs.push(jobs[i].jobId);
    } else {
      assignments.push({
        jobId: jobs[i].jobId,
        driverId: driverIds[driverCol],
        cost: costMatrix[i][driverCol],
      });
    }
  }

  return {
    assignments,
    totalCost: assignments.reduce((sum, a) => sum + a.cost, 0),
    unassignedJobs,
    strategy: "batched",
  };
}
