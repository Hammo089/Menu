import { supabase } from '../lib';
async function rpc(name: string, action: string, payload: Record<string, unknown>) {
  if (!supabase) throw new Error('Connexion au serveur indisponible.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const { data, error } = await supabase
      .rpc(name, { action, payload })
      .abortSignal(controller.signal);
    if (controller.signal.aborted)
      throw new Error(
        'Le serveur met trop de temps à répondre. Votre saisie est conservée. Vérifiez la connexion puis réessayez.',
      );
    if (error || data?.error) {
      const message = error?.message || data.error;
      if (/fetch|network|Failed|abort/i.test(message))
        throw new Error(
          'Connexion interrompue. Votre saisie est conservée ; réessayez avant de quitter.',
        );
      throw new Error(message);
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
}
export async function personnel(action: string, payload: Record<string, unknown> = {}) {
  const data = await rpc('personnel_api', action, payload);
  if (action === 'export_backup') return { ...data, ...(await planning('backup')) };
  return data;
}
export const planning = (action: string, payload: Record<string, unknown> = {}) =>
  rpc('personnel_planning', action, payload);
export const planningPeriod = (action: string, payload: Record<string, unknown> = {}) =>
  rpc('personnel_planning_period', action, payload);
export const reporting = (action: string, payload: Record<string, unknown> = {}) =>
  rpc('personnel_reporting', action, payload);
export const randomKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
export function download(blob: Blob, name: string) {
  const u = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
