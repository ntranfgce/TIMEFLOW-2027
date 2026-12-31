import { useEffect, useState } from 'react';
import { initializeDatabase, type DatabaseInitResult } from '../db';

export type DatabaseStatus =
  | { phase: 'checking' }
  | { phase: 'ready'; result: Extract<DatabaseInitResult, { ok: true }> }
  | { phase: 'error'; result: Extract<DatabaseInitResult, { ok: false }> };

export function useDatabaseInit(): DatabaseStatus {
  const [status, setStatus] = useState<DatabaseStatus>({ phase: 'checking' });

  useEffect(() => {
    let active = true;

    void initializeDatabase().then((result) => {
      if (!active) {
        return;
      }
      if (result.ok) {
        setStatus({ phase: 'ready', result });
      } else {
        setStatus({ phase: 'error', result });
      }
    });

    return () => {
      active = false;
    };
  }, []);

  return status;
}
