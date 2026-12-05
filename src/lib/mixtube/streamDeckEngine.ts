/**
 * @module mixtube/streamDeckEngine
 * @description Motor modular multinivel estilo Elgato Stream Deck (1, 2 o más niveles de carpetas)
 * con rutas de navegación (breadcrumbs), atajos de teclado [1..8] y thumbnails ilustrativos.
 *
 * Funciones 100% puras y testeables en Node para reutilizar tanto en MixTube DJ como en
 * futuras cabinas de visualizaciones dinámicas.
 */

export type StreamDeckIconId =
  | 'back'
  | 'mix_now'
  | 'automix'
  | 'karaoke'
  | 'mic'
  | 'folder_fx'
  | 'folder_transitions'
  | 'folder_stage'
  | 'folder_audio'
  | 'folder_karaoke_tools'
  | 'super_scratch'
  | 'riser_drop'
  | 'brake'
  | 'siren'
  | 'strobe_echo'
  | 'space_filter'
  | 'wax_preset'
  | 'trans_dissolve'
  | 'trans_wipe'
  | 'trans_zoom'
  | 'trans_cut'
  | 'dur_fast'
  | 'dur_club'
  | 'dur_smooth'
  | 'cast_tv'
  | 'qr_code'
  | 'titles'
  | 'visualizer'
  | 'tournament'
  | 'fullscreen'
  | 'audio_song'
  | 'audio_mic'
  | 'audio_tab'
  | 'wave_hybrid'
  | 'wave_ribbon'
  | 'wave_bars'
  | 'mute_master'
  | 'next_singer'
  | 'font_normal'
  | 'font_large'
  | 'sync_minus'
  | 'sync_plus'
  | 'sync_reset'
  | 'simple_karaoke';

export type StreamDeckAccent = 'gold' | 'sky' | 'emerald' | 'rose' | 'violet' | 'slate';

export interface StreamDeckBaseNode {
  id: string;
  label: string;
  sublabel?: string;
  icon: StreamDeckIconId;
  accent?: StreamDeckAccent;
  badgeText?: string;
  active?: boolean;
  disabled?: boolean;
  testId?: string;
}

export interface StreamDeckActionNode extends StreamDeckBaseNode {
  kind: 'action';
  actionId: string;
}

export interface StreamDeckFolderNode extends StreamDeckBaseNode {
  kind: 'folder';
  children: StreamDeckNode[];
}

export interface StreamDeckBackNode extends StreamDeckBaseNode {
  kind: 'back';
}

export type StreamDeckNode = StreamDeckActionNode | StreamDeckFolderNode;
export type StreamDeckRenderItem = StreamDeckActionNode | StreamDeckFolderNode | StreamDeckBackNode;

export interface StreamDeckBreadcrumb {
  id: string;
  label: string;
  path: string[];
}

export interface ResolvedStreamDeckPage {
  /** Ruta validada actual ([] = nivel raíz). */
  path: string[];
  /** Nivel de profundidad (1 = principal, 2 = carpeta, 3 = subcarpeta...). */
  level: number;
  /** Título de la vista actual. */
  title: string;
  /** Migas de pan interactivas para volver a cualquier nivel con 1 clic. */
  breadcrumbs: StreamDeckBreadcrumb[];
  /** Lista de teclas renderizables (incluye automáticamente "← Volver" en posición 0 en niveles >= 2). */
  items: StreamDeckRenderItem[];
}

/**
 * Resuelve la página activa de un árbol Stream Deck dada una ruta de carpetas (`path`).
 * Si una carpeta no existe, retrocede de forma segura al último nivel válido.
 */
export function resolveStreamDeckPage(
  rootNodes: StreamDeckNode[],
  path: string[],
  rootTitle = 'Principal',
): ResolvedStreamDeckPage {
  const validPath: string[] = [];
  const breadcrumbs: StreamDeckBreadcrumb[] = [{ id: 'root', label: rootTitle, path: [] }];
  let currentNodes = rootNodes;
  let currentTitle = rootTitle;

  for (const folderId of path) {
    const match = currentNodes.find(
      (n): n is StreamDeckFolderNode => n.kind === 'folder' && n.id === folderId,
    );
    if (!match) break;
    validPath.push(match.id);
    currentTitle = match.label;
    breadcrumbs.push({
      id: match.id,
      label: match.label,
      path: [...validPath],
    });
    currentNodes = match.children;
  }

  const level = validPath.length + 1;
  const items: StreamDeckRenderItem[] =
    validPath.length > 0
      ? [
          {
            kind: 'back',
            id: '__back__',
            label: 'Volver',
            sublabel: breadcrumbs[breadcrumbs.length - 2]?.label ?? rootTitle,
            icon: 'back',
            accent: 'slate',
            testId: 'sd-key-back',
          },
          ...currentNodes,
        ]
      : [...currentNodes];

  return {
    path: validPath,
    level,
    title: currentTitle,
    breadcrumbs,
    items,
  };
}

/**
 * Entra a una subcarpeta añadiendo su ID al path actual.
 */
export function enterStreamDeckFolder(path: string[], folderId: string): string[] {
  return [...path, folderId];
}

/**
 * Retrocede un nivel en el Stream Deck (devuelve `[]` si ya está en la raíz).
 */
export function stepBackStreamDeckPath(path: string[]): string[] {
  if (path.length === 0) return [];
  return path.slice(0, -1);
}
