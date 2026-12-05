/** One-off commands, as opposed to the continuous flight controls. */
export type SimAction = 'cycleCamera' | 'reset' | 'togglePause' | 'toggleHelp' | 'toggleGraphics' | 'flapsUp' | 'flapsDown' | 'toggleParkingBrake' | 'toggleMap'
  | 'toggleMiniMap'
  | 'toggleChecklist'
  | 'checklistNext'
  | AutopilotAction;

/** Buttons and knobs of the autopilot panel (KAP 140 style). */
export type AutopilotAction =
  | 'apToggle'
  | 'apHdg'
  | 'apAlt'
  | 'apVs'
  | 'apUp'
  | 'apDown'
  | 'apArm'
  | 'apBugLeft'
  | 'apBugRight'
  | 'apBugLeft10'
  | 'apBugRight10'
  | 'apAltSelectUp'
  | 'apAltSelectDown';
