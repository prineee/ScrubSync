import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { toast } from 'sonner';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
  }
}

export function handleFirestoreError(error: any, operationType: OperationType, path: string | null) {
  const errorMessage = typeof error?.message === 'string' ? error.message : String(error);
  
  const errInfo: any = {
    error: errorMessage,
    authInfo: {
      userId: auth.currentUser?.uid || null,
      email: auth.currentUser?.email || null,
      emailVerified: auth.currentUser?.emailVerified || false,
      isAnonymous: auth.currentUser?.isAnonymous || false,
    },
    operationType: String(operationType),
    path: path ? String(path) : null
  };

  // Convert to JSON string safely to avoid circular structure errors
  let jsonInfo: string;
  try {
    jsonInfo = JSON.stringify(errInfo);
  } catch (e) {
    console.warn('Circular structure detected in error info, using safe fallback');
    jsonInfo = JSON.stringify({
      error: 'Circular error info detected',
      message: errorMessage,
      operationType: String(operationType),
      path: path ? String(path) : null
    });
  }
  
  console.error('Firestore Error Detailed: ', jsonInfo);

  const isQuotaError = errorMessage.toLowerCase().includes('quota exceeded') || 
                       errorMessage.toLowerCase().includes('resource-exhausted') || 
                       errorMessage.toLowerCase().includes('quota_exceeded');

  if (isQuotaError) {
    // Save to session to prevent further spamming of the backend
    sessionStorage.setItem('firestore_quota_exhausted', 'true');
    const alertMsg = "Firestore Write Quota Exceeded (Free Tier). The limit for today has been reached. Most features like listing or bidding will be disabled until the quota resets tomorrow. Please check AI Studio console for more details.";
    toast.error(alertMsg, { 
      duration: Infinity, 
      id: 'firestore-quota-error'
    });
    console.error("CRITICAL: Firestore Quota Exceeded. Writes are currently blocked.");
  }

  throw new Error(jsonInfo);
}

/**
 * Guard function to prevent write attempts if we know quota is exceeded.
 * Returns true if quota is exceeded.
 */
export function checkQuotaExhausted(): boolean {
  return sessionStorage.getItem('firestore_quota_exhausted') === 'true';
}

async function testConnection() {
  if (checkQuotaExhausted()) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error("Please check your Firebase configuration.");
    }
  }
}
testConnection();
