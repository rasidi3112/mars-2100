import type { ContractId } from './contracts';
import { DEFAULT_CONTRACT } from './contracts';
import { DEFAULT_LAUNCH_SITE, type LaunchSiteId } from './launchSites';
import type { SiteId } from './sites';

// Launch and landing sequence state machine.
// LAUNCH_SELECT → APPROACH → SITE_SELECT → ENTRY → DESCENT → TOUCHDOWN → POST_LANDING → SETTLEMENT
// Every transition is listed explicitly; events that do not apply to the current
// stage are ignored, so repeated clicks or duplicate scene callbacks cannot skip a stage.
// Steering is a sub-step inside TOUCHDOWN, not a new stage. Skipping the cinematic
// never chooses a trajectory and records a neutral steering result.

export type LandingStage = 'LAUNCH_SELECT' | 'APPROACH' | 'SITE_SELECT' | 'ENTRY' | 'DESCENT' | 'TOUCHDOWN' | 'POST_LANDING' | 'SETTLEMENT';
export type Trajectory = 'divert' | 'direct';
export type SkillGrade = 'pending' | 'clear' | 'rough' | 'hard' | 'neutral';

export interface LandingState {
  stage: LandingStage;
  // Where on Earth the mission starts. It changes the launch film, not the rules on Mars.
  launchSiteId: LaunchSiteId;
  // The launch site is confirmed and the camera is diving toward it.
  leaving: boolean;
  siteId: SiteId | null;
  trajectory: Trajectory | null;
  contractId: ContractId;
  skillGrade: SkillGrade;
  skipped: boolean;
  // Run in which the player skipped ahead to the trajectory decision (the decision is never skipped).
  fastForwardRun: number | null;
  replay: boolean;
  landed: boolean;
  run: number;
}

export type LandingEvent =
  | { type: 'CONFIRM_LAUNCH_SITE'; launchSiteId: LaunchSiteId }
  | { type: 'CONTINUE' }
  | { type: 'SKIP' }
  | { type: 'CONFIRM_SITE'; siteId: SiteId }
  | { type: 'CHOOSE_TRAJECTORY'; trajectory: Trajectory }
  | { type: 'CHOOSE_CONTRACT'; contractId: ContractId }
  | { type: 'SKILL_RESULT'; grade: Exclude<SkillGrade, 'pending'> }
  | { type: 'STAGE_COMPLETE'; stage: LandingStage; run: number }
  | { type: 'BEGIN_SURFACE_OPS' }
  | { type: 'REPLAY' }
  | { type: 'RESET' };

export const INITIAL_LANDING: LandingState = {
  stage: 'LAUNCH_SELECT', launchSiteId: DEFAULT_LAUNCH_SITE, leaving: false, siteId: null, trajectory: null, contractId: DEFAULT_CONTRACT, skillGrade: 'pending',
  skipped: false, fastForwardRun: null, replay: false, landed: false, run: 0,
};

const CINEMATIC: LandingStage[] = ['ENTRY', 'DESCENT', 'TOUCHDOWN'];

const neutralSkill = (state: LandingState): SkillGrade => (state.skillGrade === 'pending' ? 'neutral' : state.skillGrade);

export function landingReducer(state: LandingState, event: LandingEvent): LandingState {
  if (event.type === 'RESET') return { ...INITIAL_LANDING, launchSiteId: state.launchSiteId, run: state.run + 1 };
  if (event.type === 'CHOOSE_CONTRACT') {
    if (state.stage !== 'APPROACH' && state.stage !== 'SITE_SELECT') return state;
    return state.contractId === event.contractId ? state : { ...state, contractId: event.contractId };
  }
  if (event.type === 'SKILL_RESULT') {
    if (state.skillGrade !== 'pending') return state;
    if (state.stage !== 'TOUCHDOWN' && state.stage !== 'POST_LANDING') return state;
    return { ...state, skillGrade: event.grade };
  }

  switch (state.stage) {
    case 'LAUNCH_SELECT':
      if (event.type === 'CONFIRM_LAUNCH_SITE' && !state.leaving) return { ...state, launchSiteId: event.launchSiteId, leaving: true };
      if (event.type === 'STAGE_COMPLETE' && event.stage === 'LAUNCH_SELECT' && event.run === state.run && state.leaving) return { ...state, stage: 'APPROACH', leaving: false };
      return state;

    case 'APPROACH':
      if (event.type === 'CONTINUE' || event.type === 'SKIP') return { ...state, stage: 'SITE_SELECT' };
      if (event.type === 'STAGE_COMPLETE' && event.stage === 'APPROACH') return state; // waits for the player
      return state;

    case 'SITE_SELECT':
      if (event.type === 'CONFIRM_SITE') return { ...state, stage: 'ENTRY', siteId: event.siteId, run: state.run + 1 };
      return state;

    case 'ENTRY':
    case 'DESCENT':
    case 'TOUCHDOWN': {
      if (event.type === 'SKIP') {
        // Skipping only fast-forwards the cinematic. If the landing decision has not been
        // made yet, jump to it instead of choosing a trajectory for the player.
        // A skip does not play the steering check; the result stays neutral.
        const skillGrade = neutralSkill(state);
        if (!state.trajectory) return { ...state, stage: 'DESCENT', fastForwardRun: state.run, skillGrade };
        return { ...state, stage: 'POST_LANDING', skipped: true, landed: true, skillGrade };
      }
      if (event.type === 'CHOOSE_TRAJECTORY' && state.stage === 'DESCENT' && state.trajectory === null) {
        return { ...state, trajectory: event.trajectory };
      }
      if (event.type !== 'STAGE_COMPLETE' || event.stage !== state.stage || event.run !== state.run) return state;
      if (state.stage === 'ENTRY') return { ...state, stage: 'DESCENT' };
      if (state.stage === 'DESCENT') return state.trajectory ? { ...state, stage: 'TOUCHDOWN' } : state;
      return { ...state, stage: 'POST_LANDING', landed: true };
    }

    case 'POST_LANDING':
      if (event.type === 'BEGIN_SURFACE_OPS') return { ...state, stage: 'SETTLEMENT', replay: false };
      return state;

    case 'SETTLEMENT':
      if (event.type === 'REPLAY' && state.siteId && state.trajectory) {
        // The outpost is not rebuilt on replay. Steering can be tried again; its new grade
        // is not written back into the settlement.
        return { ...state, stage: 'ENTRY', replay: true, run: state.run + 1, skillGrade: 'pending' };
      }
      return state;
  }
}

export const isCinematic = (stage: LandingStage) => CINEMATIC.includes(stage);
export const isSpaceStage = (stage: LandingStage) => stage === 'LAUNCH_SELECT' || stage === 'APPROACH' || stage === 'SITE_SELECT' || stage === 'ENTRY';

// Stage durations in seconds of animation time (the descent pauses for the trajectory decision).
export const STAGE_SECONDS = { LAUNCH_SELECT: 1.5, APPROACH: 13, ENTRY: 11, DESCENT: 19, TOUCHDOWN: 9 } as const;
// Fraction of DESCENT at which backshell separation happens and the trajectory must be chosen.
export const DECISION_POINT = 0.46;
