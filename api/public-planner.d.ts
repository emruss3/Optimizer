export function handle(
  request: Request,
  env?: Record<string, string | undefined>,
  fetchImpl?: typeof fetch,
): Promise<Response>;

declare const handler: { fetch(request: Request): Promise<Response> };
export default handler;
