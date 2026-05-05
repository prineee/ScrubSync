import React, { useState } from 'react';
import { useAuth, UserRole } from './AuthProvider';
import { LogIn, User as UserIcon, Truck, LogOut, Loader2, ShieldCheck, ChevronDown } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

export default function Layout({ children }: { children: React.ReactNode }) {
  const { user, profile, loading, signIn, logout, updateRole, previewRole, setPreviewRole } = useAuth();
  const [roleSelectionLoading, setRoleSelectionLoading] = useState(false);
  const [showViewSwitcher, setShowViewSwitcher] = useState(false);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-500" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-950 p-4 text-center">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full bg-slate-900 p-8 rounded-[32px] shadow-2xl border border-slate-800"
        >
          <div className="w-16 h-16 bg-emerald-500 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <Truck className="text-slate-900 w-8 h-8" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight mb-2 text-white uppercase italic">Scrap<span className="text-emerald-500 underline decoration-2 underline-offset-4">Sync</span></h1>
          <p className="text-slate-400 mb-2 font-sans">The sustainable bridge between your scrap and professional recycling.</p>
          <p className="text-emerald-500/80 mb-8 font-sans text-sm italic">कबाड़ से कमाई तक का सबसे आसान सफर।</p>
          <button 
            onClick={signIn}
            className="w-full bg-emerald-600 text-white py-4 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-emerald-500 transition-all shadow-lg shadow-emerald-500/10"
          >
            <LogIn className="w-5 h-5" />
            Continue with Google / गूगल से आगे बढ़ें
          </button>
        </motion.div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-950 p-4 text-center">
        <div className="max-w-md w-full bg-slate-900 p-8 rounded-[32px] shadow-2xl border border-slate-800">
          <h2 className="text-2xl font-bold mb-1 text-white uppercase italic tracking-tighter">Welcome! Who are you?</h2>
          <p className="text-emerald-500 font-bold text-[10px] uppercase tracking-[0.3em] mb-6 italic">स्वागत है! आप कौन हैं?</p>
          <div className="grid grid-cols-2 gap-4">
            <button 
              disabled={roleSelectionLoading}
              onClick={async () => {
                setRoleSelectionLoading(true);
                await updateRole('user');
                setRoleSelectionLoading(false);
              }}
              className="p-6 rounded-2xl border-2 border-slate-800 hover:border-emerald-500 text-center group transition-all bg-slate-950/50"
            >
              <UserIcon className="w-8 h-8 mx-auto mb-2 text-slate-500 group-hover:text-emerald-400" />
              <span className="font-bold text-slate-200">Seller / विक्रेता</span>
              <p className="text-[10px] text-slate-500 mt-1 uppercase tracking-wider font-bold">Sell Scrap</p>
            </button>
            <button 
              disabled={roleSelectionLoading}
              onClick={async () => {
                setRoleSelectionLoading(true);
                await updateRole('vendor');
                setRoleSelectionLoading(false);
              }}
              className="p-6 rounded-2xl border-2 border-slate-800 hover:border-indigo-500 text-center group transition-all bg-slate-950/50"
            >
              <Truck className="w-8 h-8 mx-auto mb-2 text-slate-500 group-hover:text-indigo-400" />
              <span className="font-bold text-slate-200">Buyer / खरीदार</span>
              <p className="text-[10px] text-slate-500 mt-1 uppercase tracking-wider font-bold">Buy Scrap</p>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200">
      <nav className="sticky top-0 z-50 bg-slate-950/80 backdrop-blur-md border-b border-slate-800 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-emerald-500 rounded-lg flex items-center justify-center font-bold text-slate-900">S</div>
          <span className="font-bold text-xl tracking-tighter text-white uppercase italic">Scrap<span className="text-emerald-500 underline decoration-2 underline-offset-4">Sync</span></span>
          <span className="text-[10px] uppercase tracking-[0.2em] bg-emerald-500/10 text-emerald-400 px-2 py-0.5 rounded border border-emerald-500/20 ml-2 font-bold">
            {previewRole || profile.role}
          </span>
          {profile.role === 'admin' && (
            <div className="relative ml-4">
              <button 
                onClick={() => setShowViewSwitcher(!showViewSwitcher)}
                className="flex items-center gap-1 text-[10px] uppercase font-bold tracking-widest text-slate-400 hover:text-white transition-colors bg-slate-900 px-3 py-1 rounded-lg border border-slate-800"
              >
                <ShieldCheck className="w-3 h-3 text-red-400" />
                View as: {previewRole || 'Admin'}
                <ChevronDown className={`w-3 h-3 transition-transform ${showViewSwitcher ? 'rotate-180' : ''}`} />
              </button>
              
              <AnimatePresence>
                {showViewSwitcher && (
                  <motion.div 
                    initial={{ opacity: 0, y: 10, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.95 }}
                    className="absolute top-full left-0 mt-2 w-40 bg-slate-900 border border-slate-800 rounded-xl shadow-2xl overflow-hidden py-1 z-[100]"
                  >
                    {[
                      { id: null, label: 'Default (Admin)', icon: ShieldCheck },
                      { id: 'user', label: 'User Node', icon: UserIcon },
                      { id: 'vendor', label: 'Vendor Node', icon: Truck },
                    ].map((item) => (
                      <button
                        key={item.label}
                        onClick={() => {
                          setPreviewRole(item.id as UserRole | null);
                          setShowViewSwitcher(false);
                        }}
                        className="w-full text-left px-4 py-2 text-[10px] font-bold uppercase tracking-widest hover:bg-slate-800 flex items-center gap-2 text-slate-300 hover:text-white"
                      >
                        <item.icon className="w-3 h-3" />
                        {item.label}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right hidden sm:block">
            <p className="text-sm font-bold text-white tracking-tight">{profile.name}</p>
            <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold mt-0.5">{profile.email}</p>
          </div>
          {profile.avatar && (
            <img src={profile.avatar} alt="Avatar" className="w-8 h-8 rounded-full border border-slate-700 shadow-sm" referrerPolicy="no-referrer" />
          )}
          <button onClick={logout} className="p-2 text-slate-500 hover:text-red-400 transition-colors">
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </nav>
      <main className="max-w-4xl mx-auto p-6">
        {children}
      </main>
    </div>
  );
}
