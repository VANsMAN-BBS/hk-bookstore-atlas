import { useCallback, useEffect, useState } from 'react';
import { fetchBookstoreBySlug, fetchBookstores } from '@/services/bookstores';
import type { BookstoreView, LoadState } from '@/types/views';

export function useBookstoreList(): {
  state: LoadState<BookstoreView[]>;
  reload: () => void;
} {
  const [state, setState] = useState<LoadState<BookstoreView[]>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ status: 'loading' });
    void fetchBookstores().then((result) => {
      if (!active) return;
      if (result.ok) {
        setState({ status: 'ready', data: result.data });
      } else if (result.reason === 'not_configured') {
        setState({ status: 'unconfigured' });
      } else {
        setState({ status: 'error', message: result.message });
      }
    });
    return () => {
      active = false;
    };
  }, [attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  return { state, reload };
}

export function useBookstore(slug: string | undefined): {
  state: LoadState<BookstoreView | null>;
  reload: () => void;
} {
  const [state, setState] = useState<LoadState<BookstoreView | null>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    if (!slug) {
      setState({ status: 'ready', data: null });
      return;
    }
    setState({ status: 'loading' });
    void fetchBookstoreBySlug(slug).then((result) => {
      if (!active) return;
      if (result.ok) {
        setState({ status: 'ready', data: result.data });
      } else if (result.reason === 'not_configured') {
        setState({ status: 'unconfigured' });
      } else {
        setState({ status: 'error', message: result.message });
      }
    });
    return () => {
      active = false;
    };
  }, [slug, attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  return { state, reload };
}
