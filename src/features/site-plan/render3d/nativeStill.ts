export const UHD_STILL = { width: 3840, height: 2160 } as const;

/** Keep the composition inside the still even if the live panel is wider than 16:9. */
export function stillVerticalFov(verticalDegrees: number, sourceAspect: number, outputAspect = UHD_STILL.width / UHD_STILL.height): number {
  const radians = Math.PI / 180;
  return 2 * Math.atan(Math.tan(verticalDegrees * radians / 2) * Math.max(1, sourceAspect / outputAspect)) / radians;
}
