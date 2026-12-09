"""Lift independently marked roof edges from the reference into model space."""
from math import dist

ROOF_NAMES = {
    'garage': 'Garage clipped gable roof',
    'front': 'Right front gable roof',
    'rear': 'Back overlapping front gable roof',
    'left': 'Main long hipped roof',
    'porch': 'entry-canopy',
}


def fit_roof_edges(camera, marks, garage_y, left_screen_y, left_roof):
    depths = {'garage': (garage_y-1.13, garage_y+.015), 'front': (-1.12,.045),
              'rear': (1.66,2.66), 'left': (left_screen_y-.56,left_screen_y+.27),
              'porch': (-2.99,-1.95)}
    result = {}
    for key, (outer, inner) in depths.items():
        result[key] = {part:[camera.at(uv,1, inner if part=='inner' else outer)
                             for uv in marks[key][part]] for part in ('top','lip','inner')}
        if key=='left':
            # The eave is flush with the level timber datum, even in perspective.
            result[key]['top']=[left_roof['eaveLeft'],left_roof['eaveMerge']]
            result[key]['lip']=[camera.at(uv,1,v[1]-.035)
                                for uv,v in zip(marks[key]['lip'],result[key]['top'])]
            result[key]['inner']=[camera.at(uv,1,v[1]+.78)
                                  for uv,v in zip(marks[key]['inner'],result[key]['top'])]
        fit=result[key]
        if not all(a[2]>b[2] and c[1]>b[1]+.2 and dist(b,c)>.25
                   for a,b,c in zip(fit['top'],fit['lip'],fit['inner'])):
            raise ValueError(f'{key} fascia and soffit landmarks are out of order')
    result['garage']['ridge']=camera.at(marks['garage']['ridge'],1,garage_y+1.48)
    return result
