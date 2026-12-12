import { MenuItem } from './ToolbarMenu';

interface DriveViewsProps {
  close: () => void;
  painted: boolean;
  previewOnly: boolean;
  present: boolean;
  proposed: boolean;
  hasApron: boolean;
  hasCrossing: boolean;
  onGarage: () => void;
  onCrossing: () => void;
}

// Camera availability follows the model, independently of the Review / Illustrated look.
export function DriveViews({ close, painted, previewOnly, present, proposed, hasApron, hasCrossing, onGarage, onCrossing }: DriveViewsProps) {
  const garageHint = !painted ? 'Loading model' : !hasApron ? 'No garage approach drawn' : '';
  const gradeHint = present ? 'Exit Present to select Concept grade' : 'Select Concept grade';
  const crossingHint = !proposed ? gradeHint : !painted ? 'Loading model' : !hasCrossing ? 'No crossing drawn' : '';
  return <>
    {(!previewOnly || hasApron) && (
      <MenuItem close={close} onClick={onGarage} disabled={!!garageHint} data-testid="camera-garage"
        title={garageHint || 'Eye level on the drive, at the garage'}>
        Garage{' '}
        {garageHint && <span className="block text-[10px]">{garageHint}</span>}
      </MenuItem>
    )}
    {!previewOnly && (
      <MenuItem close={close} onClick={onCrossing} disabled={!!crossingHint} data-testid="camera-frontage"
        title={crossingHint || 'Show the modeled sidewalk crossing and nearby driveway'}>
        Driveway crossing{' '}
        {crossingHint && <span className="block text-[10px]">{crossingHint}</span>}
      </MenuItem>
    )}
  </>;
}
