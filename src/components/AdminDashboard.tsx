import React, { useState, useEffect } from 'react';
import { collection, query, onSnapshot, doc, updateDoc, deleteDoc, orderBy, collectionGroup } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../firebase';
import { motion, AnimatePresence } from 'motion/react';
import { Users, Truck, IndianRupee, ShieldCheck, Trash2, ArrowUpRight, Search, Filter, Loader2, MoreVertical, LayoutGrid, Clock, ChevronDown, ChevronUp, MapPin, AlertCircle, Ban, Activity } from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// Fix Leaflet marker icon issue
// @ts-ignore
import markerIcon from 'leaflet/dist/images/marker-icon.png';
// @ts-ignore
import markerShadow from 'leaflet/dist/images/marker-shadow.png';

let DefaultIcon = L.icon({
    iconUrl: markerIcon,
    shadowUrl: markerShadow,
    iconSize: [25, 41],
    iconAnchor: [12, 41]
});

L.Marker.prototype.options.icon = DefaultIcon;

interface UserProfile {
  uid: string;
  name: string;
  email: string;
  role: 'user' | 'vendor' | 'admin';
  avatar?: string;
  createdAt?: any;
}

interface Listing {
  id: string;
  creatorId: string;
  vendorId?: string;
  description: string;
  status: 'pending' | 'bidding' | 'accepted' | 'on_the_way' | 'picked_up' | 'completed' | 'cancelled';
  cancellationReason?: string;
  paymentStatus?: 'unpaid' | 'pending' | 'paid';
  initialPrice: number;
  paymentAmount?: number;
  imageUrl: string;
  location: { address: string; lat: number; lng: number };
  vendorLocation?: { lat: number; lng: number; lastUpdate: any };
  createdAt: any;
  updatedAt: any;
}

interface Bid {
  id: string;
  listingId: string;
  vendorId: string;
  vendorName: string;
  amount: number;
  status: string;
  createdAt: any;
}

function LiveTracker({ vendorLocation, pickupLocation }: { vendorLocation: any, pickupLocation: any }) {
  const center: [number, number] = [pickupLocation.lat, pickupLocation.lng];
  const vendorPos: [number, number] = [vendorLocation.lat, vendorLocation.lng];

  return (
    <div className="w-full h-full relative z-0">
      <MapContainer 
        center={center} 
        zoom={13} 
        scrollWheelZoom={false} 
        style={{ height: '100%', width: '100%' }}
        zoomControl={false}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Marker position={center}>
          <Popup>Pickup Asset</Popup>
        </Marker>
        <Marker position={vendorPos}>
          <Popup>Courier Node</Popup>
        </Marker>
        <UpdateMapCenter center={vendorPos} />
      </MapContainer>
      <div className="absolute top-2 left-2 z-[400] bg-emerald-500 text-slate-950 px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest flex items-center gap-1 border border-slate-900 shadow-xl">
        <div className="w-1.5 h-1.5 bg-slate-950 rounded-full animate-ping" />
        SATELLITE DOWNLINK
      </div>
    </div>
  );
}

function UpdateMapCenter({ center }: { center: [number, number] }) {
  const map = useMap();
  useEffect(() => {
    map.setView(center, map.getZoom());
  }, [center, map]);
  return null;
}

export default function AdminDashboard() {
  const [activeTab, setActiveTab] = useState<'listings' | 'users' | 'vendors' | 'economy'>('listings');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [listings, setListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  useEffect(() => {
    // Listen to users
    const unsubUsers = onSnapshot(collection(db, 'users'), (snapshot) => {
      setUsers(snapshot.docs.map(d => d.data() as UserProfile));
      setLoading(false);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'users');
      setLoading(false);
    });

    // Listen to all listings
    const unsubListings = onSnapshot(query(collection(db, 'listings'), orderBy('createdAt', 'desc')), (snapshot) => {
      setListings(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Listing)));
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'listings');
    });

    return () => {
      unsubUsers();
      unsubListings();
    };
  }, []);

  const stats = {
    totalValue: listings.reduce((acc, curr) => acc + (curr.paymentAmount || curr.initialPrice || 0), 0),
    activeDeals: listings.filter(l => ['accepted', 'on_the_way', 'picked_up'].includes(l.status)).length,
    completed: listings.filter(l => l.status === 'completed').length,
    totalUsers: users.length
  };

  const updateRole = async (uid: string, newRole: string) => {
    try {
      await updateDoc(doc(db, 'users', uid), { role: newRole });
      toast.success(`Role updated to ${newRole}`);
    } catch (err) {
      toast.error("Failed to update role.");
    }
  };

  const deleteListing = async (id: string) => {
    if (!window.confirm("Are you sure you want to delete this listing?")) return;
    try {
      await deleteDoc(doc(db, 'listings', id));
      toast.success("Listing deleted");
    } catch (err: any) {
      handleFirestoreError(err, OperationType.DELETE, `listings/${id}`);
    }
  };

  const filteredData = () => {
    const search = searchTerm.toLowerCase();
    
    if (activeTab === 'listings') {
      return listings.filter(l => 
        (l.description.toLowerCase().includes(search) || 
        l.id.toLowerCase().includes(search)) &&
        (statusFilter === 'all' || l.status === statusFilter)
      );
    }
    
    if (activeTab === 'users' || activeTab === 'vendors') {
      const targetRole = activeTab === 'users' ? 'user' : 'vendor';
      return users.filter(u => 
        u.role === targetRole &&
        (u.name.toLowerCase().includes(search) || u.email.toLowerCase().includes(search))
      );
    }
    
    if (activeTab === 'economy') {
      return listings.filter(l => 
        (l.paymentStatus || l.status === 'completed' || l.status === 'cancelled') &&
        (l.description.toLowerCase().includes(search))
      );
    }
    
    return [];
  };

  const results = filteredData();

  return (
    <div className="space-y-8 pb-20 max-w-7xl mx-auto px-4">
      <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <h2 className="text-4xl font-black tracking-tighter text-white uppercase italic flex items-center gap-3">
             <div className="w-10 h-10 bg-emerald-500 rounded-xl flex items-center justify-center shadow-lg shadow-emerald-500/20"><ShieldCheck className="w-6 h-6 text-slate-900" /></div>
             Central <span className="text-emerald-500">Command</span> / <span className="text-emerald-400 text-2xl">केंद्रीय कमान</span>
          </h2>
          <p className="text-slate-500 text-[10px] sm:text-xs mt-2 uppercase tracking-[0.3em] font-black opacity-80">Autonomous Marketplace Economy Oversight Node</p>
        </div>
        <div className="flex bg-slate-900/50 backdrop-blur-md p-1.5 rounded-2xl border border-slate-800 shadow-xl overflow-x-auto no-scrollbar">
          <TabButton active={activeTab === 'listings'} onClick={() => setActiveTab('listings')} icon={LayoutGrid} label="Market" />
          <TabButton active={activeTab === 'users'} onClick={() => setActiveTab('users')} icon={Users} label="Sellers" />
          <TabButton active={activeTab === 'vendors'} onClick={() => setActiveTab('vendors')} icon={Truck} label="Vendors" />
          <TabButton active={activeTab === 'economy'} onClick={() => setActiveTab('economy')} icon={IndianRupee} label="Audit" />
        </div>
      </header>


      {/* Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total Market Cap" value={`${stats.totalValue.toLocaleString()}`} icon={IndianRupee} trend="+12%" />
        <StatCard label="Active Logistics" value={stats.activeDeals.toString()} icon={Truck} trend="Live" />
        <StatCard label="Sync'd Nodes" value={stats.totalUsers.toString()} icon={Users} trend="Active" />
        <StatCard label="Completed Deals" value={stats.completed.toString()} icon={ShieldCheck} trend="Verified" />
      </div>

      <div className="flex flex-col md:flex-row gap-4 items-center">
        <div className="relative group flex-1 w-full">
          <div className="absolute inset-0 bg-emerald-500/5 blur-xl group-hover:bg-emerald-500/10 transition-all rounded-3xl" />
          <Search className="absolute left-6 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500 z-10" />
          <input 
            type="text" 
            placeholder="Query network for nodes, assets, or UUIDs..." 
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="relative w-full bg-slate-900/80 backdrop-blur-xl border border-slate-800 rounded-[32px] py-6 pl-16 pr-8 text-white focus:ring-2 focus:ring-emerald-500 transition-all outline-none font-mono text-lg z-10"
          />
        </div>
        
        {activeTab === 'listings' && (
          <div className="relative w-full md:w-auto h-full">
             <div className="absolute inset-0 bg-slate-800/10 blur-xl rounded-2xl" />
             <div className="relative bg-slate-900 border border-slate-800 rounded-3xl p-1 flex items-center gap-1 min-w-[200px] shadow-2xl">
               <div className="pl-4 pr-2 text-slate-500">
                 <Filter className="w-4 h-4" />
               </div>
               <select 
                 value={statusFilter}
                 onChange={(e) => setStatusFilter(e.target.value)}
                 className="flex-1 bg-transparent border-none text-white text-[10px] font-black uppercase tracking-widest pl-2 pr-8 py-4 outline-none appearance-none cursor-pointer"
               >
                 <option value="all">ALL DEALS</option>
                 <option value="pending">PENDING</option>
                 <option value="bidding">BIDDING</option>
                 <option value="accepted">ACCEPTED</option>
                 <option value="on_the_way">ON THE WAY</option>
                 <option value="picked_up">PICKED UP</option>
                 <option value="completed">COMPLETED</option>
                 <option value="cancelled">CANCELLED</option>
               </select>
               <div className="absolute right-4 pointer-events-none text-slate-600">
                 <ChevronDown className="w-4 h-4" />
               </div>
             </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-700">
            <Loader2 className="w-10 h-10 animate-spin text-emerald-500 mb-4" />
            <p className="text-[10px] font-bold uppercase tracking-[0.3em] animate-pulse">Establishing Secure Uplink...</p>
          </div>
        ) : (
          <AnimatePresence mode="popLayout">
            {activeTab === 'listings' && (
              results.map(listing => (
                <ListingMonitor 
                  key={listing.id} 
                  listing={listing as Listing} 
                  onDelete={() => deleteListing(listing.id)}
                />
              ))
            )}
            {(activeTab === 'users' || activeTab === 'vendors') && (
              results.map(user => (
                <UserRow key={(user as UserProfile).uid} user={user as UserProfile} onRoleChange={(role) => updateRole((user as UserProfile).uid, role)} />
              ))
            )}
            {activeTab === 'economy' && (
              results.map(listing => (
                <PaymentRow key={listing.id} listing={listing as Listing} onDelete={() => deleteListing(listing.id)} />
              ))
            )}
            
            {results.length === 0 && (
              <div className="py-20 bg-slate-900/30 rounded-[40px] border border-dashed border-slate-800 text-center">
                <Filter className="w-12 h-12 text-slate-800 mx-auto mb-6 opacity-20" />
                <p className="text-slate-600 font-black uppercase tracking-[0.2em] text-xs">No Synchronized Records Detected on Target Frequency</p>
              </div>
            )}
          </AnimatePresence>
        )}
      </div>
    </div>
  );
}

function StatCard({ label, value, icon: Icon, trend }: { label: string, value: string, icon: any, trend: string }) {
  return (
    <div className="bg-slate-900 p-6 rounded-[32px] border border-slate-800 flex flex-col gap-1 hover:border-slate-700 transition-all">
       <div className="flex justify-between items-center mb-2">
          <div className="w-10 h-10 bg-slate-950 rounded-xl flex items-center justify-center border border-slate-800">
             <Icon className="w-5 h-5 text-emerald-500" />
          </div>
          <span className="text-[8px] font-black uppercase tracking-widest text-emerald-500 bg-emerald-500/10 px-2 py-0.5 rounded-full">{trend}</span>
       </div>
       <p className="text-2xl font-black text-white italic tracking-tighter">{value}</p>
       <p className="text-[8px] uppercase font-bold tracking-widest text-slate-600">{label}</p>
    </div>
  );
}

function TabButton({ active, onClick, icon: Icon, label }: { active: boolean, onClick: () => void, icon: any, label: string }) {
  return (
    <button 
      onClick={onClick}
      className={`flex items-center gap-3 px-8 py-3 rounded-xl font-black text-[10px] uppercase tracking-[0.2em] transition-all whitespace-nowrap ${
        active ? 'bg-emerald-600 text-white shadow-xl shadow-emerald-500/20 scale-105' : 'text-slate-500 hover:text-slate-300'
      }`}
    >
      <Icon className={`w-4 h-4 ${active ? 'animate-pulse' : ''}`} />
      {label}
    </button>
  );
}

function ListingMonitor({ listing, onDelete }: { listing: Listing, onDelete: () => any, key?: any }) {
  const [expanded, setExpanded] = useState(false);
  const [bids, setBids] = useState<Bid[]>([]);
  const [imageExpanded, setImageExpanded] = useState(false);
  
  useEffect(() => {
    if (expanded) {
      const q = query(collection(db, 'listings', listing.id, 'bids'), orderBy('amount', 'desc'));
      const unsub = onSnapshot(q, (snapshot) => {
        setBids(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Bid)));
      }, (error) => {
        handleFirestoreError(error, OperationType.LIST, `listings/${listing.id}/bids`);
      });
      return () => unsub();
    }
  }, [expanded, listing.id]);

  const forceStatus = async (status: string) => {
    try {
      await updateDoc(doc(db, 'listings', listing.id), { status, updatedAt: new Date() });
      toast.success(`Forced status to ${status}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `listings/${listing.id}`);
    }
  };

  const acceptBid = async (bid: Bid) => {
    try {
      await updateDoc(doc(db, 'listings', listing.id), {
        status: 'accepted',
        vendorId: bid.vendorId,
        updatedAt: new Date()
      });
      await updateDoc(doc(db, 'listings', listing.id, 'bids', bid.id), {
        status: 'accepted'
      });
      toast.success("Bid accepted on behalf of user");
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `listings/${listing.id} and bids/${bid.id}`);
    }
  };
  
  const statusColors = {
    pending: 'bg-amber-500/10 text-amber-500 border-amber-500/20',
    bidding: 'bg-blue-500/10 text-blue-500 border-blue-500/20',
    accepted: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20',
    on_the_way: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20 animate-pulse',
    picked_up: 'bg-orange-500/10 text-orange-500 border-orange-500/20',
    completed: 'bg-green-500/10 text-green-500 border-green-500/20',
    cancelled: 'bg-red-500/10 text-red-500 border-red-500/20'
  };

  return (
    <motion.div 
      layout
      className="bg-slate-900 rounded-[32px] border border-slate-800 overflow-hidden hover:border-slate-700 transition-all font-sans"
    >
      <AnimatePresence>
        {imageExpanded && (
          <motion.div 
            initial={{ opacity: 0 }} 
            animate={{ opacity: 1 }} 
            exit={{ opacity: 0 }}
            onClick={() => setImageExpanded(false)}
            className="fixed inset-0 z-[100] bg-black/95 flex items-center justify-center p-4 backdrop-blur-xl"
          >
            <img src={listing.imageUrl} className="max-w-full max-h-full object-contain rounded-2xl shadow-2xl" referrerPolicy="no-referrer" />
            <p className="absolute bottom-10 text-slate-500 font-mono text-[10px] uppercase tracking-[0.3em] font-black">Click anywhere to exit bypass view</p>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
         <div className="flex items-center gap-6">
            <div 
              onClick={() => setImageExpanded(true)}
              className="w-20 h-20 rounded-2xl bg-slate-950 overflow-hidden flex-shrink-0 border border-slate-800 cursor-zoom-in hover:scale-105 transition-transform"
            >
               <img src={listing.imageUrl} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
            </div>
            <div>
               <div className="flex items-center gap-3 mb-1">
                  <h4 className="text-white font-black text-lg italic tracking-tight">{listing.description}</h4>
                  <span className={`px-3 py-1 rounded-full text-[8px] font-black uppercase tracking-widest border ${statusColors[listing.status]}`}>
                     {listing.status.replace('_', ' ')}
                  </span>
               </div>
               <div className="flex items-center gap-4 text-slate-500 text-[10px] font-bold uppercase tracking-widest">
                  <span className="flex items-center gap-1"><MapPin className="w-3 h-3 text-emerald-500" /> {listing.location.address.slice(0, 30)}...</span>
                  <span className="w-1 h-1 bg-slate-800 rounded-full" />
                  <span className="flex items-center gap-1 text-emerald-400 font-mono italic"><IndianRupee className="w-3 h-3" />{listing.initialPrice}</span>
                  <span className="w-1 h-1 bg-slate-800 rounded-full" />
                  <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> {format(listing.createdAt?.toDate?.() || new Date(), 'MMM d, HH:mm')}</span>
               </div>
            </div>
         </div>

         <div className="flex items-center gap-4">
            <div className="text-right flex-shrink-0">
               <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest mb-1 text-right">Vendor Actions</p>
               <div className="flex gap-1 justify-end">
                  {listing.status === 'accepted' && (
                    <button onClick={() => forceStatus('on_the_way')} className="px-2 py-1 bg-emerald-500 text-slate-950 text-[8px] font-black uppercase rounded shadow-lg shadow-emerald-500/20">On Way</button>
                  )}
                  {listing.status === 'on_the_way' && (
                    <button onClick={() => forceStatus('picked_up')} className="px-2 py-1 bg-orange-500 text-slate-950 text-[8px] font-black uppercase rounded shadow-lg shadow-orange-500/20">Pickup</button>
                  )}
                  {listing.status === 'picked_up' && (
                    <button onClick={() => forceStatus('completed')} className="px-2 py-1 bg-green-500 text-slate-950 text-[8px] font-black uppercase rounded shadow-lg shadow-green-500/20">Complete</button>
                  )}
               </div>
            </div>
            <div className="h-10 w-px bg-slate-800 mx-2" />
            <div className="flex gap-2">
               <button onClick={() => setExpanded(!expanded)} className="p-3 bg-slate-950 text-slate-400 rounded-xl hover:text-white border border-slate-800 transition-all">
                  {expanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
               </button>
               <button onClick={onDelete} className="p-3 bg-red-500/10 text-red-500 rounded-xl hover:bg-red-500 hover:text-white transition-all border border-red-500/20">
                  <Trash2 className="w-5 h-5" />
               </button>
            </div>
         </div>
      </div>

      <AnimatePresence>
        {expanded && (
          <motion.div 
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="border-t border-slate-800 bg-slate-950/50"
          >
            <div className="p-8 space-y-6">
               <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  {/* Status Logs */}
                  <div className="space-y-4">
                     <h5 className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
                        <Activity className="w-3 h-3 text-emerald-500" /> Operational Log
                     </h5>
                     
                     {/* Live Map for Active Jobs */}
                     {['on_the_way', 'picked_up'].includes(listing.status) && (
                       <div className="h-48 rounded-2xl overflow-hidden border border-slate-800 shadow-2xl relative mb-4">
                          {(listing as any).vendorLocation ? (
                            <LiveTracker 
                              vendorLocation={(listing as any).vendorLocation} 
                              pickupLocation={listing.location} 
                            />
                          ) : (
                            <div className="w-full h-full bg-slate-950 flex flex-col items-center justify-center text-center p-6">
                               <Loader2 className="w-6 h-6 text-indigo-500 animate-spin mb-2" />
                               <p className="text-[8px] font-bold text-slate-500 uppercase tracking-widest">Awaiting Courier GPS Relay...</p>
                            </div>
                          )}
                       </div>
                     )}

                     <div className="space-y-4 relative pl-4 border-l-2 border-slate-800">
                        <div className="relative">
                           <div className="absolute -left-[21px] top-1 w-3 h-3 bg-emerald-500 rounded-full border-2 border-slate-950" />
                           <p className="text-xs text-white font-bold">Node Created</p>
                           <p className="text-[9px] text-slate-500 font-mono">{format(listing.createdAt?.toDate?.() || new Date(), 'PPpp')}</p>
                        </div>
                        {listing.status === 'cancelled' && (
                          <div className="relative">
                             <div className="absolute -left-[21px] top-1 w-3 h-3 bg-red-500 rounded-full border-2 border-slate-950" />
                             <p className="text-xs text-red-400 font-bold">Deal Terminated</p>
                             <p className="text-[9px] text-slate-500 font-bold uppercase tracking-widest mt-1">Reason: {listing.cancellationReason}</p>
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2 pt-4">
                           <button onClick={() => forceStatus('pending')} className="px-3 py-1 bg-slate-900 border border-slate-700 text-[8px] font-black text-slate-400 uppercase rounded hover:text-white">Reset Pending</button>
                           <button onClick={() => forceStatus('cancelled')} className="px-3 py-1 bg-red-500/10 border border-red-500/20 text-[8px] font-black text-red-500 uppercase rounded hover:bg-red-500 hover:text-white">Hard Cancel</button>
                        </div>
                     </div>
                  </div>

                  {/* Bids Monitor */}
                  <div className="space-y-4">
                     <h5 className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
                        <IndianRupee className="w-3 h-3 text-emerald-500" /> Network Bids
                     </h5>
                     <div className="space-y-2">
                        {bids.map(bid => (
                          <div key={bid.id} className="bg-slate-900 p-4 rounded-xl border border-slate-800 flex justify-between items-center group">
                             <div>
                                <p className="text-xs text-white font-bold">{bid.vendorName}</p>
                                <p className="text-[9px] text-slate-500 font-mono uppercase tracking-widest">UID: {bid.vendorId.slice(-8)}</p>
                             </div>
                             <div className="flex items-center gap-4">
                                <p className="text-lg font-mono text-emerald-400 italic flex items-center gap-0.5"><IndianRupee className="w-4 h-4" />{bid.amount}</p>
                                {listing.status === 'pending' || listing.status === 'bidding' ? (
                                   <button 
                                     onClick={() => acceptBid(bid)}
                                     className="px-3 py-1.5 bg-emerald-500 text-slate-950 text-[10px] font-black uppercase rounded-lg shadow-lg shadow-emerald-500/20"
                                   >
                                     Override Accept
                                   </button>
                                ) : bid.status === 'accepted' ? (
                                   <div className="px-3 py-1.5 bg-emerald-500/20 text-emerald-400 text-[8px] font-black uppercase rounded-lg border border-emerald-500/30">
                                      Accepted
                                   </div>
                                ) : null}
                             </div>
                          </div>
                        ))}
                        {bids.length === 0 && <p className="text-[10px] text-slate-700 uppercase font-black text-center py-4 italic tracking-widest">Awaiting Market Movement...</p>}
                     </div>
                  </div>
               </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

function UserRow({ user, onRoleChange }: { user: UserProfile, onRoleChange: (role: string) => any, key?: any }) {
  return (
    <motion.div 
      initial={{ opacity: 0, y: 10 }} 
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      className="bg-slate-900 border border-slate-800 rounded-2xl p-6 flex items-center justify-between group hover:border-slate-700 transition-all font-sans"
    >
      <div className="flex items-center gap-4">
        {user.avatar ? (
          <img src={user.avatar} className="w-12 h-12 rounded-xl border border-slate-800 grayscale group-hover:grayscale-0 transition-all" referrerPolicy="no-referrer" />
        ) : (
          <div className="w-12 h-12 bg-slate-800 rounded-xl flex items-center justify-center font-bold text-slate-600">
            {user.name.charAt(0)}
          </div>
        )}
        <div>
          <h4 className="text-white font-bold tracking-tight italic">{user.name}</h4>
          <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">{user.email}</p>
        </div>
      </div>
      <div className="flex items-center gap-6">
        <div className="text-right hidden sm:block">
          <p className="text-[10px] font-extrabold text-slate-600 uppercase tracking-[0.2em] mb-1">Access Level</p>
          <select 
            value={user.role} 
            onChange={(e) => onRoleChange(e.target.value)}
            className="bg-slate-950 border border-slate-800 text-emerald-400 text-[10px] font-black uppercase tracking-widest rounded-lg px-3 py-1 outline-none appearance-none cursor-pointer hover:border-emerald-500 transition-colors"
          >
            <option value="user">Seller Node</option>
            <option value="vendor">Vendor Node</option>
            <option value="admin">System Admin</option>
          </select>
        </div>
        <button className="p-2 text-slate-700 hover:text-white transition-colors">
          <MoreVertical className="w-5 h-5" />
        </button>
      </div>
    </motion.div>
  );
}

function PaymentRow({ listing, onDelete }: { listing: Listing, onDelete: () => any, key?: any }) {
  const statusColors = {
    paid: 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20',
    pending: 'text-amber-400 bg-amber-400/10 border-amber-400/20',
    unpaid: 'text-rose-400 bg-rose-400/10 border-rose-400/20'
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 10 }} 
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      className="bg-slate-900 border border-slate-800 rounded-3xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-6 group hover:border-slate-700 transition-all font-sans"
    >
      <div className="flex items-center gap-5">
        <div className="w-16 h-16 bg-slate-950 rounded-2xl flex flex-col items-center justify-center border border-slate-800 shadow-xl overflow-hidden">
          <img src={listing.imageUrl} className="w-full h-full object-cover opacity-60" referrerPolicy="no-referrer" />
        </div>
        <div>
          <h4 className="text-white font-black italic tracking-tight">{listing.description}</h4>
          <div className="flex items-center gap-3 mt-1">
             <span className="text-[9px] text-slate-500 font-bold uppercase tracking-widest">ID: {listing.id.slice(-8)}</span>
             <span className="w-1 h-1 bg-slate-800 rounded-full" />
             <span className="text-[9px] text-emerald-400 font-black italic tracking-widest flex items-center gap-0.5"><IndianRupee className="w-2.5 h-2.5" />{listing.initialPrice}</span>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between sm:justify-end gap-10">
        <div className="text-right">
           <p className="text-[9px] font-black text-slate-600 uppercase tracking-widest mb-1.5">Capital State</p>
           <span className={`px-4 py-1.5 rounded-full text-[9px] font-black uppercase tracking-[0.2em] border ${statusColors[listing.paymentStatus || 'unpaid']}`}>
             {listing.paymentStatus || 'Awaiting Cycle'}
           </span>
        </div>
        <div className="text-right">
           <p className="text-[9px] font-black text-slate-600 uppercase tracking-widest mb-1.5">Net Asset Value</p>
           <p className="text-2xl font-mono text-white italic flex items-center gap-1 justify-end"><IndianRupee className="w-5 h-5" />{(listing.paymentAmount || 0).toLocaleString()}</p>
        </div>
        <div className="flex gap-2">
           <button onClick={onDelete} className="p-3 bg-red-500/10 text-red-500 rounded-2xl hover:bg-red-500 hover:text-white transition-all border border-red-500/20">
             <Trash2 className="w-5 h-5" />
           </button>
           <button className="p-3 bg-emerald-500/10 text-emerald-500 rounded-2xl hover:bg-emerald-500 hover:text-white transition-all border border-emerald-500/20">
             <ArrowUpRight className="w-5 h-5" />
           </button>
        </div>
      </div>
    </motion.div>
  );
}
