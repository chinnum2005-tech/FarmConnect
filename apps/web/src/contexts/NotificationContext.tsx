import { createContext, useContext, useState, useCallback, useEffect, useRef, ReactNode } from 'react';
import api from '../services/api';

export type NotificationType = 'success' | 'info' | 'warning' | 'error';

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  timestamp: Date;
  read: boolean;
  link?: string;
}

interface NotificationContextType {
  notifications: Notification[];
  unreadCount: number;
  addNotification: (n: Omit<Notification, 'id' | 'timestamp' | 'read'>) => void;
  markAsRead: (id: string) => void;
  markAllRead: () => void;
  removeNotification: (id: string) => void;
  clearAll: () => void;
  refreshNow: () => void;
}

const NotificationContext = createContext<NotificationContextType>({
  notifications: [],
  unreadCount: 0,
  addNotification: () => {},
  markAsRead: () => {},
  markAllRead: () => {},
  removeNotification: () => {},
  clearAll: () => {},
  refreshNow: () => {},
});

function getUserKey(suffix: string): string {
  try {
    const raw = localStorage.getItem('user');
    const u = raw ? JSON.parse(raw) : null;
    const uid = u?.id || u?.email || 'anon';
    return `agrotrace_notif_${suffix}_${uid}`;
  } catch {
    return `agrotrace_notif_${suffix}_anon`;
  }
}

function readSet(key: string): Set<string> {
  try {
    const arr = JSON.parse(localStorage.getItem(key) || '[]');
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function writeSet(key: string, set: Set<string>) {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set).slice(-100)));
  } catch {
    // ignore storage quota errors
  }
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [serverNotifications, setServerNotifications] = useState<Notification[]>([]);
  const [localNotifications, setLocalNotifications] = useState<Notification[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(() => readSet(getUserKey('read')));
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => readSet(getUserKey('dismissed')));
  const activeUserRef = useRef<string | null>(null);

  const fetchFeed = useCallback(async () => {
    const token = localStorage.getItem('token');
    if (!token) {
      setServerNotifications([]);
      return;
    }

    const currentKey = getUserKey('read');
    if (activeUserRef.current !== currentKey) {
      activeUserRef.current = currentKey;
      setReadIds(readSet(getUserKey('read')));
      setDismissedIds(readSet(getUserKey('dismissed')));
    }

    try {
      const res = await api.get('/notifications/feed');
      if (res.data?.success && Array.isArray(res.data.data)) {
        const mapped: Notification[] = res.data.data.map((item: any) => ({
          id: item.id,
          type: (['success', 'info', 'warning', 'error'].includes(item.type) ? item.type : 'info') as NotificationType,
          title: item.title,
          message: item.message,
          timestamp: new Date(item.timestamp),
          read: false,
          link: item.link,
        }));
        setServerNotifications(mapped);
      }
    } catch {
      // Silent retry on next poll so UI never flickers when offline/logged out
    }
  }, []);

  useEffect(() => {
    fetchFeed();
    const interval = setInterval(fetchFeed, 10000);
    const onFocus = () => fetchFeed();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') fetchFeed();
    };
    const onCustomRefresh = () => fetchFeed();

    window.addEventListener('focus', onFocus);
    window.addEventListener('storage', onFocus);
    window.addEventListener('agrotrace-refresh', onCustomRefresh);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', onFocus);
      window.removeEventListener('agrotrace-refresh', onCustomRefresh);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [fetchFeed]);

  const notifications: Notification[] = [...localNotifications, ...serverNotifications]
    .filter(n => !dismissedIds.has(n.id))
    .map(n => ({ ...n, read: readIds.has(n.id) || n.read }))
    .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());

  const unreadCount = notifications.filter(n => !n.read).length;

  const addNotification = useCallback((n: Omit<Notification, 'id' | 'timestamp' | 'read'>) => {
    const newNotif: Notification = {
      ...n,
      id: `local-${Date.now()}`,
      timestamp: new Date(),
      read: false,
    };
    setLocalNotifications(prev => [newNotif, ...prev].slice(0, 20));
  }, []);

  const markAsRead = useCallback((id: string) => {
    setReadIds(prev => {
      const next = new Set(prev);
      next.add(id);
      writeSet(getUserKey('read'), next);
      return next;
    });
  }, []);

  const markAllRead = useCallback(() => {
    setReadIds(prev => {
      const next = new Set(prev);
      for (const n of [...localNotifications, ...serverNotifications]) {
        next.add(n.id);
      }
      writeSet(getUserKey('read'), next);
      return next;
    });
  }, [localNotifications, serverNotifications]);

  const removeNotification = useCallback((id: string) => {
    setLocalNotifications(prev => prev.filter(n => n.id !== id));
    setDismissedIds(prev => {
      const next = new Set(prev);
      next.add(id);
      writeSet(getUserKey('dismissed'), next);
      return next;
    });
  }, []);

  const clearAll = useCallback(() => {
    setDismissedIds(prev => {
      const next = new Set(prev);
      for (const n of [...localNotifications, ...serverNotifications]) {
        next.add(n.id);
      }
      writeSet(getUserKey('dismissed'), next);
      return next;
    });
    setLocalNotifications([]);
  }, [localNotifications, serverNotifications]);

  return (
    <NotificationContext.Provider value={{
      notifications,
      unreadCount,
      addNotification,
      markAsRead,
      markAllRead,
      removeNotification,
      clearAll,
      refreshNow: fetchFeed,
    }}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  return useContext(NotificationContext);
}
