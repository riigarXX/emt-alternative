// Mensaje legible de un error capturado (en JS se puede lanzar cualquier cosa).
export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e))
