/** Deck and the material renderer both require WebGL. Don't start a second GPU
 * renderer on a device that refused to create the context in the first place. */
export function classifyRenderFallback(error: Error): 'no-webgl' | 'simple-massing' {
  return /(?:creating|create|unavailable|not supported).*webgl|webgl.*(?:could not be created|not supported|unavailable)/i.test(error.message)
    ? 'no-webgl' : 'simple-massing';
}
