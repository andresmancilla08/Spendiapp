import { useEffect, useState } from 'react';
import {
  collection, query, where, onSnapshot, updateDoc, doc,
  orderBy, writeBatch, deleteDoc, limit,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { NotificationDoc } from '../types/friend';

/** Las más recientes; las de antes no se muestran ni cuentan para "sin leer". */
export const NOTIFICATIONS_LIMIT = 100;

export function useNotifications(uid: string) {
  const [notifications, setNotifications] = useState<NotificationDoc[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!uid) return;

    const q = query(
      collection(db, 'notifications'),
      where('toUserId', '==', uid),
      orderBy('createdAt', 'desc'),
      // Sin tope, una cuenta con años de avisos los bajaba todos en cada apertura
      // (y la campana del header también escucha esta consulta).
      limit(NOTIFICATIONS_LIMIT),
    );

    const unsub = onSnapshot(q, (snap) => {
      setNotifications(
        snap.docs.map((d) => ({ id: d.id, ...d.data() }) as NotificationDoc),
      );
      setLoading(false);
    }, (err) => {
      // Igual que en useFriends: sin callback de error el estado de carga no baja.
      console.warn('useNotifications error:', err.code);
      setLoading(false);
    });

    return unsub;
  }, [uid]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const markAsRead = async (notifId: string): Promise<void> => {
    await updateDoc(doc(db, 'notifications', notifId), { read: true });
  };

  const markAllAsRead = async (): Promise<void> => {
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    // Firestore batches max 500 ops — chunk if needed
    const CHUNK = 500;
    for (let i = 0; i < unread.length; i += CHUNK) {
      const batch = writeBatch(db);
      unread.slice(i, i + CHUNK).forEach((n) => {
        batch.update(doc(db, 'notifications', n.id), { read: true });
      });
      await batch.commit();
    }
  };

  const deleteNotification = async (notifId: string): Promise<void> => {
    await deleteDoc(doc(db, 'notifications', notifId));
  };

  return { notifications, loading, unreadCount, markAsRead, markAllAsRead, deleteNotification };
}
