export const CONTRACT_VERSION = 1;
export const REVIEW_STATUS = Object.freeze({ RESERVED:'reserved', COMPLETED:'completed', FAILED:'failed' });
export const DEFAULT_POLICY = Object.freeze({ freeReviewsPerMonth:2, freeReviewsAccumulate:false, detectorsPerReview:Object.freeze(['similarity','ai_estimate']), creditsPerSuccessfulReview:1, technologyBudgetUSD:0, paidServicesRequireApproval:true });
export const INITIAL_LANGUAGES = Object.freeze(['es','en','pt']);
// Contract-only: real permissions, verification and state transitions belong to the server.
