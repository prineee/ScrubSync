/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AuthProvider, useAuth } from './components/AuthProvider';
import Layout from './components/Layout';
import UserApp from './components/UserApp';
import VendorApp from './components/VendorApp';
import AdminDashboard from './components/AdminDashboard';
import { Toaster } from 'sonner';

function AppContent() {
  const { profile, previewRole } = useAuth();

  return (
    <Layout>
      {!profile ? (
        null // Layout handles !user and !profile for login/role selection via its own logic
      ) : (previewRole || profile.role) === 'admin' ? (
        <AdminDashboard />
      ) : (previewRole || profile.role) === 'user' ? (
        <UserApp />
      ) : (
        <VendorApp />
      )}
    </Layout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Toaster position="top-center" richColors />
      <AppContent />
    </AuthProvider>
  );
}

