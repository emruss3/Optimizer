/** Deck and the material renderer both require WebGL. Don't start a second GPU
 * renderer on a device that refused to create the context in the first place. */
export function classifyRenderFallback(error: Error): 'no-webgl' | 'interrupted' | 'simple-massing' {
  if (/webgl context lost/i.test(error.message)) return 'interrupted';
  return /(?:creating|create|unavailable|not supported).*webgl|webgl.*(?:could not be created|not supported|unavailable)/i.test(error.message)
    ? 'no-webgl' : 'simple-massing';
}
