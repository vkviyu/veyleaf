/** Local UI ↔ main only. These capabilities are never exposed to the remote website. */
export interface PageBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface OriginalPageState {
  id: string;
  url: string;
  loading: boolean;
  error: string;
  notice: string;
  popupURL: string;
  canGoBack: boolean;
  canGoForward: boolean;
  closed: boolean;
}
export type OriginalPageAction = 'back' | 'forward' | 'reload' | 'stop' | 'open-popup';
export interface OriginalPageAPI {
  open(id: string, url: string, bounds: PageBounds): Promise<void>;
  resize(id: string, bounds: PageBounds): Promise<void>;
  action(id: string, action: OriginalPageAction): Promise<void>;
  close(id: string): Promise<void>;
  onState(callback: (state: OriginalPageState) => void): () => void;
}
