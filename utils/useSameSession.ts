import { useCallback, useRef } from 'react';
import { bridge } from './GASBridge';

/** Diz se a sessão ainda é a de quem abriu a tela. Depois da saída, nada dela pode voltar para este navegador. */
export function useSameSession(): () => boolean {
  const openedRef = useRef(bridge.sessionEpoch);
  return useCallback(() => bridge.sessionEpoch === openedRef.current, []);
}
