import {
  collection,
  doc,
  writeBatch,
  Timestamp,
  addDoc,
  getDoc,
  updateDoc,
  arrayUnion,
  deleteDoc,
} from 'firebase/firestore';
import { db, functions } from '../config/firebase';
import { httpsCallable } from 'firebase/functions';
import type { SharedParticipant, MirrorRef, SharedTransaction } from '../types/sharedTransaction';
import type { TransactionType } from '../types/transaction';
import { calcSharedAmount } from '../utils/sharedCalc';
import { categoryForOtherUser } from '../utils/sharedCategory';
import { calculateInstallments, calculateInstallmentDates } from '../utils/installmentCalc';
import * as Crypto from 'expo-crypto';

interface CreateSharedParams {
  participants: SharedParticipant[]; // incluye al owner con su porcentaje como primer elemento
  ownerUid: string;
  ownerUserName: string;
  baseDoc: {
    type: TransactionType;
    category: string;
    description: string;
    cardId?: string;
    isFixed: boolean;
  };
  amount: number;
  installmentCount: number;
  withInterest: boolean;
  teaValue: number | null;
  selectedDate: Date;
  sharedType?: 'expense_share' | 'income_claim';
}

interface DeleteSharedParams {
  sharedId: string;
  currentUserUid: string;
  currentUserName: string;
  currentUserDisplayName?: string;
  description: string;
}

export function useSharedTransactions() {
  async function createSharedTransaction(params: CreateSharedParams): Promise<{ sharedId: string; mirrorRefs: MirrorRef[] }> {
    const {
      participants, ownerUid, ownerUserName, baseDoc,
      amount, installmentCount, withInterest, teaValue, selectedDate,
      sharedType = 'expense_share',
    } = params;

    const sharedId = doc(collection(db, 'sharedTransactions')).id;
    const batch = writeBatch(db);
    const mirrorRefs: MirrorRef[] = [];
    const interestRate = (withInterest && teaValue != null) ? teaValue : 0;
    const isInstallment = installmentCount > 1;
    const isIncomeClaim = sharedType === 'income_claim';

    // Separar participantes con cuenta de externos.
    // Quien va al 0% también recibe su documento y su notificación: es la trazabilidad
    // del gasto ("esto se compró contigo, pero lo asume el otro"). Su importe efectivo
    // es 0, así que aparece en su historial sin tocarle balance ni presupuesto.
    const realParticipants = participants.filter((p) => !p.isExternal);
    const externalParticipants = participants.filter((p) => p.isExternal);
    const participantUids = realParticipants.map((p) => p.uid);

    // Extraer cardId para no propagarlo a mirrors
    const { cardId, ...baseDocWithoutCard } = baseDoc;

    for (const participant of realParticipants) {
      const isOwner = participant.uid === ownerUid;
      // income_claim: amigos reciben egreso; expense_share: todos el mismo tipo
      const docType = isIncomeClaim && !isOwner ? 'expense' : baseDoc.type;
      // El amigo no tiene mis categorías personalizadas: su copia va a `other`.
      const docCategory = isOwner ? baseDoc.category : categoryForOtherUser(baseDoc.category, docType);

      const sharedFields = {
        isShared: true,
        sharedType,
        sharedId,
        sharedOwnerUid: ownerUid,
        sharedOwnerUserName: ownerUserName,
        sharedParticipants: participants,
        // income_claim: monto completo para todos; expense_share: proporcional al porcentaje
        sharedAmount: isIncomeClaim ? amount : calcSharedAmount(amount, interestRate, installmentCount, participant.percentage),
      };

      if (isInstallment) {
        // Para cuotas: calcular sobre el monto proporcional al porcentaje del participante.
        // `income_claim` se reclama entero, nunca se divide (hoy no llega aquí porque las
        // cuotas exigen gasto, pero el contrato es ese).
        const participantBaseAmount = isIncomeClaim
          ? amount
          : Math.round(amount * participant.percentage / 100);
        const amounts = calculateInstallments(
          participantBaseAmount,
          installmentCount,
          withInterest ? teaValue : null,
        );
        const dates = calculateInstallmentDates(selectedDate, installmentCount);
        const groupId = Crypto.randomUUID();

        amounts.forEach((amt, i) => {
          const ref = doc(collection(db, 'transactions'));
          batch.set(ref, {
            userId: participant.uid,
            ...baseDocWithoutCard,
            type: docType,
            category: docCategory,
            ...(isOwner && cardId ? { cardId } : {}),
            amount: amt,
            date: Timestamp.fromDate(dates[i]),
            createdAt: Timestamp.fromDate(new Date()),
            isFixed: false,
            installmentGroupId: groupId,
            installmentNumber: i + 1,
            installmentTotal: installmentCount,
            isInstallment: true,
            ...sharedFields,
            // En cuotas el documento guarda MI cuota, no el total del grupo. Quien va
            // al 0% tiene cuotas de cero, y de un cero no se deduce lo que le deben:
            // sin estos dos campos su reporte de amigos mostraría 0.
            sharedGroupAmount: amount,
            sharedInterestRate: interestRate,
          });
          mirrorRefs.push({
            uid: participant.uid,
            transactionId: ref.id,
            installmentGroupId: groupId,
          });
        });
      } else {
        const ref = doc(collection(db, 'transactions'));
        const sharedAmount = isIncomeClaim ? amount : calcSharedAmount(amount, interestRate, 1, participant.percentage);
        batch.set(ref, {
          userId: participant.uid,
          ...baseDocWithoutCard,
          type: docType,
          category: docCategory,
          ...(isOwner && cardId ? { cardId } : {}),
          amount,
          date: Timestamp.fromDate(selectedDate),
          createdAt: Timestamp.fromDate(new Date()),
          ...sharedFields,
          sharedAmount,
        });
        mirrorRefs.push({ uid: participant.uid, transactionId: ref.id });
      }
    }

    // Doc de coordinación en /sharedTransactions/{sharedId}
    const coordRef = doc(db, 'sharedTransactions', sharedId);
    const coordData: SharedTransaction = {
      sharedId,
      ownerUid,
      createdAt: Timestamp.fromDate(new Date()),
      mirrorRefs,
      participantUids,
      ...(externalParticipants.length > 0 && {
        externalParticipants: externalParticipants.map((p) => ({
          email: p.email!,
          displayName: p.displayName,
          percentage: p.percentage,
        })),
      }),
    };
    batch.set(coordRef, coordData);

    await batch.commit();

    // Registrar a los invitados por correo para cuando creen su cuenta. Lo hace el
    // servidor (las reglas no dejan escribir el correo de otra persona). No es
    // crítico: el gasto ya quedó guardado, y un fallo aquí ya no corta las
    // notificaciones de abajo ni hace creer que el gasto no se guardó.
    if (externalParticipants.length > 0) {
      try {
        await httpsCallable(functions, 'registerExternalInvites')({
          sharedId,
          description: baseDoc.description,
        });
      } catch (err) {
        console.warn('[shared] no se pudieron registrar los invitados externos', err);
      }
    }

    // Enviar notificaciones a participantes no-owner con cuenta (fuera del batch — no crítico)
    const ownerParticipant = realParticipants.find((p) => p.uid === ownerUid);
    const ownerDisplayName = ownerParticipant?.displayName || ownerUserName;
    const nonOwners = realParticipants.filter((p) => p.uid !== ownerUid);
    const notifType = isIncomeClaim ? 'income_claim_added' : 'shared_transaction_added';
    for (const p of nonOwners) {
      await addDoc(collection(db, 'notifications'), {
        toUserId: p.uid,
        type: notifType,
        data: {
          fromUserId: ownerUid,
          fromUserName: ownerUserName,
          fromDisplayName: ownerDisplayName,
          sharedId,
          // Para abrir el historial en el mes del movimiento, no en el actual.
          txYear: selectedDate.getFullYear(),
          txMonth: selectedDate.getMonth(),
          description: baseDoc.description,
          // La misma cifra que se le escribió en su documento: `calcSharedAmount` a
          // secas guardaba el reparto plano incluso en reclamos de ingreso (que van
          // enteros) y en cuotas con interés (que se amortizan).
          sharedAmount: isIncomeClaim
            ? amount
            : installmentCount > 1
              ? calculateInstallments(Math.round((amount * p.percentage) / 100), installmentCount, withInterest ? teaValue : null)[0]
              : calcSharedAmount(amount, interestRate, 1, p.percentage),
        },
        read: false,
        createdAt: Timestamp.fromDate(new Date()),
      });
    }

    // Quien parte una serie fija necesita los ids recién creados para enlazarla
    // con la vieja (`fixedSplitInto`) y para completar campos privados (notas).
    return { sharedId, mirrorRefs };
  }

  /**
   * Recorta una serie FIJA compartida sin borrarla: aplica el mismo alcance a la copia
   * de cada participante. Es lo que hace que "solo este mes" y "de este mes en adelante"
   * signifiquen lo mismo para todos los implicados en vez de solo para quien lo pulsa.
   */
  async function trimSharedFixedSeries(params: {
    sharedId: string;
    scope: 'single' | 'fromNow';
    year: number;
    month: number;
    currentUserUid: string;
  }): Promise<{ orphaned: number }> {
    const { sharedId, scope, year, month, currentUserUid } = params;
    let mirrorRefs: MirrorRef[] = [];
    try {
      const coordSnap = await getDoc(doc(db, 'sharedTransactions', sharedId));
      if (coordSnap.exists()) mirrorRefs = (coordSnap.data() as SharedTransaction).mirrorRefs ?? [];
    } catch {
      // permiso denegado o red — abajo se cae a la copia propia
    }
    if (mirrorRefs.length === 0) return { orphaned: -1 }; // sin coordinación: lo resuelve el llamador

    const patch = scope === 'single'
      ? { fixedSkipMonths: arrayUnion(`${year}_${month}`) }
      : { fixedCancelledFrom: Timestamp.fromDate(new Date(year, month, 1)) };

    let orphaned = 0;
    for (const ref of mirrorRefs) {
      try {
        await updateDoc(doc(db, 'transactions', ref.transactionId), patch);
      } catch (e) {
        // La propia SÍ es crítica: si esa falla, no ha pasado nada y hay que decirlo.
        if (ref.uid === currentUserUid) throw e;
        orphaned++;
      }
    }
    return { orphaned };
  }

  async function deleteSharedTransaction(params: DeleteSharedParams): Promise<{ orphaned: number }> {
    const { sharedId, currentUserUid, currentUserName, currentUserDisplayName, description } = params;
    const resolvedDisplayName = currentUserDisplayName || currentUserName;

    // Si el doc de coordinación no existe o no tenemos permiso (la otra cuenta fue eliminada),
    // continuamos silenciosamente — el llamador se encargará de borrar su propia transacción.
    let coordData: SharedTransaction | null = null;
    let orphaned = 0;
    try {
      const coordSnap = await getDoc(doc(db, 'sharedTransactions', sharedId));
      if (coordSnap.exists()) coordData = coordSnap.data() as SharedTransaction;
    } catch {
      // permiso denegado o error de red — omitir limpieza de mirrors
    }

    if (coordData) {
      // Borrar cada mirror individualmente — alguno puede ya no existir
      // (cuenta del otro participante eliminada) y un batch fallaría entero.
      // Los fallos se cuentan: si quedan copias vivas, el llamador no debe
      // anunciar que se eliminó, porque los demás seguirán viéndolo en su balance.
      for (const ref of coordData.mirrorRefs) {
        try {
          await deleteDoc(doc(db, 'transactions', ref.transactionId));
        } catch {
          orphaned++;
        }
      }
      try {
        await deleteDoc(doc(db, 'sharedTransactions', sharedId));
      } catch {
        // No crítico
      }
    }

    // Notificaciones — no críticas, no propagar errores
    if (coordData) {
      const others = coordData.participantUids.filter((uid) => uid !== currentUserUid);
      for (const uid of others) {
        try {
          await addDoc(collection(db, 'notifications'), {
            toUserId: uid,
            type: 'shared_transaction_deleted',
            data: {
              fromUserId: currentUserUid,
              fromUserName: currentUserName,
              fromDisplayName: resolvedDisplayName,
              sharedId,
              description,
              sharedAmount: 0,
            },
            read: false,
            createdAt: Timestamp.fromDate(new Date()),
          });
        } catch {
          // notificación no crítica
        }
      }
    }

    return { orphaned };
  }

  return { createSharedTransaction, deleteSharedTransaction, trimSharedFixedSeries };
}
