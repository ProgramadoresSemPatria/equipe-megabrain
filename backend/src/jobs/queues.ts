/** Nomes das filas pg-boss (design.md, "Filas"). Um lugar só, para quem enfileira não importar quem processa. */
export const ANALYSIS_QUEUE = 'analysis.run';
export const DEFENSE_QUESTION_QUEUE = 'defense.question';
export const DEADLINE_DEFENSE_START_QUEUE = 'deadline.defense-start';
export const DEADLINE_DEFENSE_ANSWER_QUEUE = 'deadline.defense-answer';
export const DEFENSE_EVALUATE_QUEUE = 'defense.evaluate';
export const RESULTS_FINALIZE_QUEUE = 'results.finalize';
export const CERTIFICATES_ISSUE_QUEUE = 'certificates.issue';
export const CHALLENGE_PROVISION_QUEUE = 'challenge.provision';
export const CHALLENGE_EVALUATE_STEP_QUEUE = 'challenge.evaluate-step';
export const CHALLENGE_PIPELINE_TIMEOUT_QUEUE = 'challenge.pipeline-timeout';
export const CHALLENGE_CLOSE_QUEUE = 'challenge.close';
export const DEADLINE_CHALLENGE_QUEUE = 'deadline.challenge';
export const CHALLENGE_RECORD_PIPELINE_QUEUE = 'challenge.record-pipeline';
