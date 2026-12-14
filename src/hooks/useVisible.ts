import { useSyncExternalStore } from 'react'

const subscribeVisibility = (cb: () => void) => {
  document.addEventListener('visibilitychange', cb)
  return () => document.removeEventListener('visibilitychange', cb)
}

export const useVisible = () => useSyncExternalStore(subscribeVisibility, () => document.visibilityState !== 'hidden')
