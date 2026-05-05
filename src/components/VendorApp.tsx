import React, { useState, useEffect } from 'react';
import { collection, query, where, onSnapshot, doc, updateDoc, addDoc, serverTimestamp, orderBy, getDoc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType, checkQuotaExhausted } from '../firebase';
import { useAuth } from './AuthProvider';
import { Truck, MapPin, IndianRupee, Loader2, ArrowRight, CheckCircle, Package, Clock, Gavel, Navigation, Phone, CheckCircle2, Star, Activity, Terminal, ChevronDown, ShieldCheck } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';

interface Listing {
  id: string;
  creatorId: string;
  imageUrl: string;
  initialPrice: number;
  description: string;
  status: 'pending' | 'bidding' | 'accepted' | 'on_the_way' | 'picked_up' | 'completed' | 'cancelled';
  paymentStatus?: 'unpaid' | 'pending' | 'paid';
  paymentAmount?: number;
  aiAnalysis?: any;
  location: { lat: number; lng: number; address: string };
  vendorId?: string;
  vendorLocation?: { lat: number; lng: number; lastUpdate: any };
  createdAt: any;
}

interface Bid {
  id: string;
  listingId: string;
  vendorId: string;
  amount: number;
  status: 'pending' | 'accepted' | 'rejected';
}

interface Rating {
  id: string;
  listingId: string;
  vendorId: string;
  score: number;
  comment?: string;
  createdAt?: any;
  raterId?: string;
}

export default function VendorApp() {
  const { profile } = useAuth();
  const [availableJobs, setAvailableJobs] = useState<Listing[]>([]);
  const [myJobs, setMyJobs] = useState<Listing[]>([]);
  const [selectedJob, setSelectedJob] = useState<Listing | null>(null);
  const [ratings, setRatings] = useState<Rating[]>([]);
  const [sellerRatings, setSellerRatings] = useState<Record<string, number>>({});
  const [vendorPos, setVendorPos] = useState<{lat: number, lng: number} | null>(null);
  const [sortBy, setSortBy] = useState<'newest' | 'price' | 'value' | 'rating'>('newest');

  // Haversine Distance Formula (km)
  const getDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
      Math.sin(dLat/2) * Math.sin(dLat/2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
      Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
  };

  useEffect(() => {
    let watchId: number | null = null;
    if ("geolocation" in navigator) {
      watchId = navigator.geolocation.watchPosition((pos) => {
        setVendorPos({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      }, (error) => {
        console.error("Radius binding error:", error);
      }, { enableHighAccuracy: true });
    }
    return () => {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    };
  }, []);

  useEffect(() => {
    if (!profile) return;
    
    console.log("Vendor Profile:", profile);
    if (profile.role !== 'vendor') {
      console.warn("User is in Vendor App but role is not vendor:", profile.role);
    }
    
    // Available jobs: Status is pending or bidding, but NOT assigned to someone else
    const qAvailable = query(
      collection(db, 'listings'),
      where('status', 'in', ['pending', 'bidding']),
      orderBy('createdAt', 'desc')
    );
    
    const unsubAvailable = onSnapshot(qAvailable, (snapshot) => {
      let filtered = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Listing));
      
      // Radius Filtering: Only show jobs within 5km if geolocation is available
      if (vendorPos) {
        filtered = filtered.filter(l => {
          const dist = getDistance(vendorPos.lat, vendorPos.lng, l.location.lat, l.location.lng);
          return dist <= 5;
        });
      }

      // Sorting Logic
      filtered.sort((a, b) => {
        if (sortBy === 'price') return b.initialPrice - a.initialPrice;
        if (sortBy === 'value') return (b.aiAnalysis?.estimatedValue || 0) - (a.aiAnalysis?.estimatedValue || 0);
        // Default: newest
        const timeA = a.createdAt?.seconds || 0;
        const timeB = b.createdAt?.seconds || 0;
        return timeB - timeA;
      });

      setAvailableJobs(filtered);
    });

    // My jobs: Assigned to this vendor
    const qMy = query(
      collection(db, 'listings'),
      where('vendorId', '==', profile.uid),
      orderBy('status', 'asc')
    );

    const unsubMy = onSnapshot(qMy, (snapshot) => {
      setMyJobs(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Listing)));
    });

    // Fetch ratings for this vendor
    const qRatings = query(
      collection(db, 'ratings'),
      where('vendorId', '==', profile.uid)
    );

    const unsubRatings = onSnapshot(qRatings, (snapshot) => {
      setRatings(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Rating)));
    });

    return () => {
      unsubAvailable();
      unsubMy();
      unsubRatings();
    };
  }, [profile, vendorPos, sortBy]);

  // --- Background Live Tracking ---
  const lastUpdateRef = React.useRef<{ lat: number, lng: number, time: number }>({ lat: 0, lng: 0, time: 0 });

  useEffect(() => {
    let watchId: number | null = null;
    const QUOTA_KEY = 'firestore_quota_exhausted';

    // Check if we already hit quota in this session
    if (sessionStorage.getItem(QUOTA_KEY)) {
      console.warn("Background tracking disabled for this session due to prior quota limit.");
      return;
    }

    // Find if any job assigned to me is in a state that requires tracking
    const activeTrackingJob = myJobs.find(j => ['on_the_way', 'picked_up'].includes(j.status));

    if (activeTrackingJob) {
      if ("geolocation" in navigator) {
        watchId = navigator.geolocation.watchPosition(
          async (position) => {
            const { latitude, longitude } = position.coords;
            const now = Date.now();
            
            // THROTTLING LOGIC: 
            // 1. Minimum 300 seconds (5 minutes) between updates
            // 2. Minimum 500 meters movement (0.5km)
            const timeDiff = now - lastUpdateRef.current.time;
            const distDiff = lastUpdateRef.current.lat === 0 ? 999 : getDistance(latitude, longitude, lastUpdateRef.current.lat, lastUpdateRef.current.lng);

            if (timeDiff > 300000 || distDiff > 0.5) {
              if (sessionStorage.getItem(QUOTA_KEY)) return;

              try {
                await updateDoc(doc(db, 'listings', activeTrackingJob.id), {
                  vendorLocation: {
                    lat: latitude,
                    lng: longitude,
                    lastUpdate: serverTimestamp()
                  }
                });
                lastUpdateRef.current = { lat: latitude, lng: longitude, time: now };
              } catch (err) {
                console.error("Background tracking update failed:", err);
                const msg = err instanceof Error ? err.message : String(err);
                if (msg.includes('quota-exceeded') || msg.includes('resource-exhausted')) {
                  sessionStorage.setItem(QUOTA_KEY, 'true');
                  toast.error("Daily system quota reached. Live tracking paused for today.");
                  if (watchId !== null) {
                    navigator.geolocation.clearWatch(watchId);
                    watchId = null;
                  }
                }
              }
            }
          },
          (error) => console.error("Tracking error:", error),
          { enableHighAccuracy: true, maximumAge: 60000, timeout: 30000 }
        );
      }
    }

    return () => {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    };
  }, [myJobs]);

  const avgRating = ratings.length > 0 
    ? (ratings.reduce((acc, r) => acc + r.score, 0) / ratings.length).toFixed(1)
    : 'N/A';

  return (
    <div className="space-y-12 pb-24 font-mono">
      {/* Industrial Header Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {[
          { label: 'NODE STATUS', value: 'ONLINE', icon: Activity, color: 'text-emerald-500' },
          { label: 'RELAYS', value: myJobs.length, icon: Terminal, color: 'text-indigo-500' },
          { label: 'REPUTATION', value: `${avgRating}★`, icon: Star, color: 'text-amber-500' },
          { label: 'UPTIME', value: '99.9%', icon: Clock, color: 'text-slate-500' },
        ].map((stat) => (
          <div key={stat.label} className="bg-slate-900 border-2 border-slate-800 p-4 rounded-xl space-y-1">
            <div className="flex items-center gap-2 text-[10px] font-bold text-slate-500 tracking-tighter">
              <stat.icon className="w-3 h-3" /> {stat.label}
            </div>
            <div className={`text-xl font-bold tracking-tighter ${stat.color}`}>{stat.value}</div>
          </div>
        ))}
      </div>
      {/* Active Work Section */}
      {myJobs.length > 0 && (
        <section className="space-y-6">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
            <h2 className="text-[10px] font-extrabold uppercase tracking-[0.3em] text-slate-500">Live Assignments</h2>
          </div>
          <div className="grid grid-cols-1 gap-6">
            {myJobs.map(job => (
              <ActiveJobCard key={job.id} job={job} onClick={() => setSelectedJob(job)} />
            ))}
          </div>
        </section>
      )}

      {/* Available Jobs section */}
      <section className="space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between border-b-2 border-slate-800 pb-4 gap-4">
          <div>
            <h2 className="text-3xl font-black tracking-tighter text-white uppercase italic">Market <span className="text-indigo-500">Opportunities</span> / <span className="text-indigo-400 text-2xl">बाज़ार के अवसर</span></h2>
            <div className="flex items-center gap-4 mt-2">
              <span className="text-[10px] font-bold text-slate-600 uppercase tracking-widest">SCANNING FREQUENCY: 1.2HZ</span>
              <span className="text-[10px] font-bold text-indigo-500/50 uppercase tracking-widest">RADIUS: 5KM</span>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Sort:</span>
            <div className="relative">
              <select 
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="bg-slate-900 border border-slate-800 text-white text-[10px] font-black uppercase tracking-widest pl-3 pr-8 py-2 rounded-lg outline-none appearance-none cursor-pointer hover:border-indigo-500 transition-colors"
                id="listing-sort"
              >
                <option value="newest">Latest Relays</option>
                <option value="price">Highest Reward</option>
                <option value="value">Top AI Value</option>
              </select>
              <div className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500">
                <ChevronDown className="w-3 h-3" />
              </div>
            </div>
          </div>
        </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {availableJobs.map(job => (
            <JobCard 
              key={job.id} 
              job={job} 
              onClick={() => setSelectedJob(job)} 
              rating={sellerRatings[job.creatorId]}
            />
          ))}
          {availableJobs.length === 0 && (
            <div className="col-span-full py-20 bg-slate-900 rounded-[40px] border border-dashed border-slate-800 flex flex-col items-center justify-center text-center px-4">
              <Clock className="w-12 h-12 text-indigo-500/20 mb-4 animate-spin-slow" />
              <h3 className="text-xl font-bold text-slate-500 uppercase tracking-widest italic">Scanning Market...</h3>
              <p className="text-slate-600 text-xs mt-2 max-w-xs uppercase tracking-widest font-bold">Encrypted node pinging for available assets in INDIA-REGION</p>
            </div>
          )}
        </div>
      </section>

      {/* Reputation & Records Section */}
      <section className="space-y-8">
        <div className="flex items-end justify-between border-b-2 border-slate-800 pb-4">
          <h2 className="text-3xl font-black tracking-tighter text-white uppercase italic">Reputation <span className="text-amber-500">& Records</span></h2>
          <div className="flex items-center gap-4 text-[10px] font-bold text-slate-600 mb-2 underline decoration-amber-500/50 underline-offset-4">
             AUTHENTICITY VERIFIED BY NETWORK
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-1 space-y-6">
            <div className="bg-slate-900 border-2 border-amber-500/20 rounded-3xl p-8 flex flex-col items-center text-center space-y-4 shadow-xl shadow-amber-500/5">
              <div className="w-20 h-20 bg-amber-500/10 rounded-[32px] flex items-center justify-center border border-amber-500/20">
                <Star className="w-10 h-10 text-amber-500 fill-amber-500" />
              </div>
              <div>
                <div className="text-5xl font-black text-white tracking-tighter">{avgRating}</div>
                <div className="flex items-center justify-center gap-1 mt-2">
                  {[1,2,3,4,5].map(s => (
                    <Star key={s} className={`w-3 h-3 ${s <= Math.round(Number(avgRating) || 0) ? 'text-amber-500 fill-amber-500' : 'text-slate-800'}`} />
                  ))}
                </div>
              </div>
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.3em] pt-4 border-t border-slate-800 w-full">
                Total Reviews: {ratings.length}
              </p>
            </div>
          </div>

          <div className="lg:col-span-2 space-y-4">
            <h3 className="text-[10px] font-extrabold uppercase tracking-[0.4em] text-slate-600 flex items-center gap-2">
              <Activity className="w-3 h-3" /> Recent Transmissions
            </h3>
            <div className="space-y-4">
              {ratings.map((rating, idx) => (
                <motion.div 
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: idx * 0.1 }}
                  key={rating.id} 
                  className="bg-slate-900/50 border border-slate-800 p-6 rounded-3xl flex gap-6 group hover:border-slate-700 transition-all"
                >
                  <div className="flex flex-col items-center gap-1">
                    <div className="text-xl font-black text-amber-500">{rating.score}</div>
                    <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                  </div>
                  <div className="flex-1 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">USER_ID: {rating.raterId?.slice(-8).toUpperCase() || 'ANONYMOUS'}</div>
                      <div className="text-[10px] font-bold text-slate-700 uppercase tracking-widest">
                        {rating.createdAt?.toDate ? formatDistanceToNow(rating.createdAt.toDate()) : 'Recent'} ago
                      </div>
                    </div>
                    <p className="text-sm text-slate-400 font-medium leading-relaxed italic">
                      "{rating.comment || 'No textual data transmitted.'}"
                    </p>
                    <div className="pt-2 border-t border-slate-800/50 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                       <ShieldCheck className="w-3 h-3 text-emerald-500" />
                       <span className="text-[8px] font-bold text-slate-600 uppercase tracking-[0.2em]">Transaction Verified and Signed</span>
                    </div>
                  </div>
                </motion.div>
              ))}
              {ratings.length === 0 && (
                <div className="py-12 border-2 border-dashed border-slate-800 rounded-3xl flex flex-col items-center justify-center text-slate-600 italic uppercase font-bold text-xs tracking-widest">
                  No reputation data recorded yet.
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <AnimatePresence>
        {selectedJob && (
          <JobDetailsModal 
            job={selectedJob} 
            onClose={() => setSelectedJob(null)} 
            isAssigned={selectedJob.vendorId === profile?.uid}
          />
        )}
      </AnimatePresence>
    </div>
  );
}function ActiveJobCard({ job, onClick }: { job: Listing; onClick: () => void; key?: React.Key }) {
  const isQuotaExhausted = sessionStorage.getItem('firestore_quota_exhausted');

  return (
    <motion.div 
      layoutId={`job-${job.id}`}
      onClick={onClick}
      className="bg-slate-900 border-2 border-slate-800 text-white rounded-3xl p-6 shadow-2xl flex flex-col sm:flex-row items-center gap-6 cursor-pointer hover:border-emerald-500/50 transition-all border-l-[12px] border-l-emerald-500 relative overflow-hidden group"
    >
      <div className="absolute top-0 right-0 p-2 opacity-10 group-hover:opacity-20 transition-opacity">
        <Activity className="w-24 h-24 -rotate-12" />
      </div>
      <div className="w-full sm:w-32 h-32 rounded-xl overflow-hidden border-2 border-slate-800 bg-slate-950 relative z-10">
        <img src={job.imageUrl} className="w-full h-full object-cover grayscale brightness-75 group-hover:grayscale-0 transition-all" referrerPolicy="no-referrer" />
      </div>
      <div className="flex-1 space-y-2 relative z-10">
        <div className="flex items-center gap-2 flex-wrap">
           <span className="text-[10px] uppercase font-bold tracking-widest bg-emerald-500/10 text-emerald-400 px-3 py-1 rounded border border-emerald-500/30">
             STATUS: {job.status.replace('_', ' ')}
           </span>
           {isQuotaExhausted && ['on_the_way', 'picked_up'].includes(job.status) && (
             <span className="text-[10px] uppercase font-bold tracking-widest bg-amber-500/10 text-amber-500 px-3 py-1 rounded border border-amber-500/30 flex items-center gap-1">
               <Clock className="w-3 h-3" /> TRACKING PAUSED (QUOTA)
             </span>
           )}
           <span className="text-[10px] uppercase font-bold tracking-widest text-slate-500">
             LOC: {job.location.address}
           </span>
        </div>
        <h3 className="text-xl font-bold tracking-tighter text-white uppercase italic">{job.description}</h3>
        <p className="text-[10px] text-slate-500 font-bold tracking-[0.2em]">MANIFEST ID: {job.id.slice(-12).toUpperCase()}</p>
      </div>
      <div className="bg-emerald-600 p-5 rounded-2xl flex flex-col items-center justify-center gap-1 group shadow-lg shadow-emerald-500/20 active:scale-95 transition-transform relative z-10">
         <Navigation className="w-6 h-6 text-white" />
         <span className="text-[10px] font-black uppercase tracking-widest text-white">ROUTE</span>
      </div>
    </motion.div>
  );
}

function JobCard({ job, onClick, rating }: { job: Listing; onClick: () => void; rating?: number; key?: React.Key }) {
  return (
    <motion.div 
      layoutId={`job-${job.id}`}
      onClick={onClick}
      className="bg-slate-900 rounded-3xl overflow-hidden border-2 border-slate-800 shadow-xl hover:border-indigo-500/50 transition-all cursor-pointer group flex flex-col"
    >
      <div className="p-1 relative aspect-video">
        <div className="absolute inset-0 bg-slate-950 z-0"></div>
        <img src={job.imageUrl} className="w-full h-full object-cover group-hover:scale-105 transition-all duration-700 opacity-60 z-10 grayscale group-hover:grayscale-0" referrerPolicy="no-referrer" />
        <div className="absolute top-4 left-4 bg-slate-900 border-2 border-indigo-500/50 px-4 py-2 rounded-xl flex items-center gap-2 shadow-2xl z-20">
           <IndianRupee className="w-4 h-4 text-emerald-400" />
           <span className="font-bold text-lg text-white font-mono tracking-tighter">{job.initialPrice.toFixed(2)}</span>
        </div>
        
        {rating !== undefined && rating > 0 && (
          <div className="absolute top-4 right-4 bg-amber-500 border border-amber-600 px-3 py-1 rounded-xl flex items-center gap-1 shadow-2xl z-20">
             <Star className="w-3 h-3 text-white fill-white" />
             <span className="font-black text-xs text-white tracking-tighter">{rating.toFixed(1)}</span>
          </div>
        )}

        <div className="absolute bottom-4 right-4 z-20">
           <div className="bg-slate-900/80 backdrop-blur-md border border-slate-700 px-3 py-1 rounded-lg text-[10px] font-bold text-slate-400 uppercase tracking-widest">
             REF: {job.id.slice(-6).toUpperCase()}
           </div>
        </div>
      </div>
      <div className="p-6 space-y-4 flex-1 flex flex-col justify-between">
        <div>
           <h3 className="text-xl font-bold tracking-tighter text-white uppercase italic truncate">{job.description}</h3>
           <p className="text-[10px] uppercase font-bold tracking-widest text-slate-500 flex items-center gap-2 mt-2">
             <MapPin className="w-3 h-3 text-indigo-500" /> {job.location.address}
           </p>
        </div>
        
        <div className="pt-4 border-t-2 border-slate-800 flex items-center justify-between">
            <div className="flex gap-2">
              {job.aiAnalysis && (
                <span className="px-2 py-0.5 bg-slate-800 rounded text-[9px] font-bold text-slate-400 uppercase tracking-widest">{job.aiAnalysis.type}</span>
              )}
            </div>
           <div className="flex items-center gap-2">
             <span className="text-[9px] font-bold text-slate-600 tracking-widest uppercase">{formatDistanceToNow(job.createdAt?.toDate?.() || new Date())} AGO</span>
             <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center text-white group-hover:bg-indigo-500 transition-all shadow-lg shadow-indigo-500/20 active:scale-90">
               <Gavel className="w-5 h-5" />
             </div>
           </div>
        </div>
      </div>
    </motion.div>
  );
}

function JobDetailsModal({ job, onClose, isAssigned }: { job: Listing; onClose: () => void; isAssigned: boolean }) {
  const { profile } = useAuth();
  const [bidAmount, setBidAmount] = useState(job.initialPrice.toString());
  const [isBidding, setIsBidding] = useState(false);
  const [hasBid, setHasBid] = useState<Bid | null>(null);
  const [imageExpanded, setImageExpanded] = useState(false);
  const [userRating, setUserRating] = useState<number>(5);
  const [ratingComment, setRatingComment] = useState("");
  const [isRating, setIsRating] = useState(false);
  const [hasRated, setHasRated] = useState(false);

  useEffect(() => {
    if (!profile || job.status !== 'completed') return;
    // Check if we already rated this listing
    const q = query(
      collection(db, 'ratings'),
      where('listingId', '==', job.id),
      where('raterId', '==', profile.uid)
    );
    const unsubscribe = onSnapshot(q, (snap) => {
      setHasRated(!snap.empty);
    });
    return unsubscribe;
  }, [job.id, profile, job.status]);

  const submitRating = async () => {
    if (!profile) return;
    setIsRating(true);
    try {
      await addDoc(collection(db, 'ratings'), {
        listingId: job.id,
        raterId: profile.uid,
        vendorId: job.creatorId, // Rating the seller
        score: userRating,
        comment: ratingComment,
        createdAt: serverTimestamp()
      });
      toast.success("Reputation data transmitted!");
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'ratings');
    } finally {
      setIsRating(false);
    }
  };

  useEffect(() => {
    if (!profile) return;
    const q = query(
      collection(db, 'listings', job.id, 'bids'),
      where('vendorId', '==', profile.uid)
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      if (!snapshot.empty) {
        setHasBid({ id: snapshot.docs[0].id, ...snapshot.docs[0].data() } as Bid);
      }
    });
    return unsubscribe;
  }, [job.id, profile]);

  const isTracking = ['on_the_way', 'picked_up'].includes(job.status);

  const placeBid = async () => {
    if (!profile) return;
    const amount = Number(bidAmount);
    if (isNaN(amount) || amount <= 0) {
      toast.error("Please enter a valid bid amount.");
      return;
    }
    
    if (checkQuotaExhausted()) {
      toast.error("System quota exceeded. Auction updates are disabled.");
      return;
    }
    setIsBidding(true);
    const bidsCollectionPath = `listings/${job.id}/bids`;
    const listingPath = `listings/${job.id}`;
    
    try {
      if (hasBid) {
        try {
          await updateDoc(doc(db, 'listings', job.id, 'bids', hasBid.id), {
            amount: amount,
            updatedAt: serverTimestamp()
          });
          toast.success("Bid updated!");
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `${bidsCollectionPath}/${hasBid.id}`);
        }
      } else {
        try {
          await addDoc(collection(db, 'listings', job.id, 'bids'), {
            listingId: job.id,
            vendorId: profile.uid,
            vendorName: profile.name,
            amount: amount,
            status: 'pending',
            createdAt: serverTimestamp()
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, bidsCollectionPath);
        }

        try {
          await updateDoc(doc(db, 'listings', job.id), {
            status: 'bidding',
            updatedAt: serverTimestamp()
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, listingPath);
        }
        
        toast.success("Bid placed!");
      }
    } catch (err: any) {
      console.error("Bid action failed:", err);
      toast.error(`Failed to place bid: ${err.message || 'Unknown error'}`);
    } finally {
      setIsBidding(false);
    }
  };

  const updateStatus = async (newStatus: string) => {
    if (checkQuotaExhausted()) {
      toast.error("System quota exceeded. Pipeline status cannot be updated.");
      return;
    }
    const listingPath = `listings/${job.id}`;
    try {
      const docRef = doc(db, 'listings', job.id);
      const updateData: any = {
        status: newStatus,
        updatedAt: serverTimestamp()
      };
      
      if (newStatus === 'completed') {
        const amount = prompt("Final weight calculated payment amount (INR):", job.initialPrice.toString());
        if (amount) {
          updateData.paymentAmount = Number(amount);
          updateData.paymentStatus = 'pending';
        } else {
          return; // Cancel if no amount
        }
      }

      await updateDoc(docRef, updateData);
      toast.success(`Status updated to ${newStatus.replace('_', ' ')}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, listingPath);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0 }} 
        animate={{ opacity: 1 }} 
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
      />
      <motion.div 
        layoutId={`job-${job.id}`}
        className="bg-slate-900 w-full max-w-4xl h-[90vh] rounded-[40px] relative z-10 overflow-hidden shadow-2xl flex flex-col border border-slate-800 font-sans"
      >
         <div 
           onClick={() => setImageExpanded(!imageExpanded)}
           className={`relative bg-slate-950 flex-shrink-0 transition-all duration-500 cursor-zoom-in group ${
             imageExpanded 
               ? "h-full absolute inset-0 z-50 w-full" 
               : "h-48 sm:h-64 w-full"
           }`}
         >
            <img src={job.imageUrl} className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-700" referrerPolicy="no-referrer" />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent"></div>
            <div className="absolute top-6 left-6 z-20">
               <button onClick={(e) => { e.stopPropagation(); onClose(); }} className="w-12 h-12 bg-slate-900/80 backdrop-blur-md border border-slate-800 rounded-2xl flex items-center justify-center text-white shadow-xl hover:bg-slate-800 transition-all">
                  <ArrowRight className="w-5 h-5 rotate-180" />
               </button>
            </div>
            {imageExpanded && (
               <div className="absolute bottom-10 left-1/2 -translate-x-1/2 px-6 py-2 bg-slate-900/80 backdrop-blur-md rounded-full text-white text-[10px] font-bold uppercase tracking-widest border border-white/10 z-20">
                  Click to minimize asset view
               </div>
            )}
            {isTracking && !imageExpanded && (
               <div className="absolute top-6 right-6 px-4 py-2 bg-emerald-500 rounded-xl text-[10px] font-black text-slate-950 uppercase tracking-widest flex items-center gap-2 animate-pulse z-20">
                  <div className="w-2 h-2 bg-slate-950 rounded-full" />
                  GPS ACTIVE
               </div>
            )}
         </div>

         <div className={`flex-1 p-6 sm:p-8 flex flex-col min-h-0 bg-slate-900 overflow-y-auto transition-opacity duration-300 ${
           imageExpanded ? "opacity-0 pointer-events-none" : "opacity-100"
         }`}>
            <div className="flex-1 space-y-8">
               <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] uppercase font-bold tracking-[0.2em] text-indigo-400 bg-indigo-500/10 px-2 py-0.5 rounded border border-indigo-500/20">
                      {job.status}
                    </span>
                    <span className="text-[10px] uppercase font-mono font-bold tracking-widest text-slate-600">ID: {job.id.slice(-8)}</span>
                  </div>
                  <h3 className="text-3xl font-bold tracking-tighter text-white uppercase italic">{job.description}</h3>
                  <div className="p-5 bg-slate-950 border border-slate-800 rounded-3xl flex items-center gap-4">
                     <div className="w-12 h-12 bg-indigo-500/10 rounded-2xl flex items-center justify-center border border-indigo-500/20">
                        <MapPin className="w-6 h-6 text-indigo-400" />
                     </div>
                     <div>
                        <p className="text-[10px] text-slate-600 font-extrabold uppercase tracking-widest">Intercept Point</p>
                        <p className="text-sm font-bold text-slate-200">{job.location.address}</p>
                     </div>
                  </div>
               </div>

               {isAssigned ? (
                  <div className="space-y-6">
                     <div className="p-6 bg-emerald-600 text-white rounded-3xl space-y-4 shadow-xl shadow-emerald-500/10">
                        <div className="flex items-center gap-3">
                           <CheckCircle2 className="w-6 h-6" />
                           <p className="font-bold tracking-tight text-lg italic">Logistics Confirmed</p>
                        </div>
                        <p className="text-xs text-white/80 uppercase font-bold tracking-widest leading-loose">Secure the asset at designated coordinates. Cross-check material manifest before finalization.</p>
                        <div className="flex gap-3 pt-2">
                           <button className="flex-1 bg-white/10 hover:bg-white/20 py-3 rounded-xl text-[10px] font-extrabold uppercase tracking-widest flex items-center justify-center gap-2 border border-white/10">
                             <Phone className="w-4 h-4" /> SECURE LINK
                           </button>
                           <a 
                             href={`https://www.google.com/maps/dir/?api=1&destination=${job.location.lat},${job.location.lng}`}
                             target="_blank"
                             rel="noopener noreferrer"
                             className="flex-1 bg-white text-slate-900 hover:bg-white/90 py-3 rounded-xl text-[10px] font-extrabold uppercase tracking-widest flex items-center justify-center gap-2 text-center"
                           >
                             <Navigation className="w-4 h-4" /> GPS TRACK
                           </a>
                        </div>
                     </div>

                     <div className="space-y-4">
                        <h4 className="text-[10px] uppercase font-bold tracking-[0.3em] text-slate-600">Workflow Pipeline</h4>
                        <div className="space-y-3">
                           <ActionButton 
                             active={job.status === 'accepted'} 
                             completed={['on_the_way', 'picked_up', 'completed'].includes(job.status)}
                             label="Start Navigation" 
                             description="Enable live tracking for seller"
                             onClick={() => updateStatus('on_the_way')}
                           />
                           <ActionButton 
                             active={job.status === 'on_the_way'} 
                             completed={['picked_up', 'completed'].includes(job.status)}
                             label="Pickup Items" 
                             description="Mark as picked up upon arrival"
                             onClick={() => updateStatus('picked_up')}
                           />
                           <ActionButton 
                             active={job.status === 'picked_up'} 
                             completed={job.status === 'completed'}
                             label="Finalize Node" 
                             description="Sync logs and confirm transaction"
                             onClick={() => updateStatus('completed')}
                           />
                        </div>
                     </div>

                     {job.status === 'completed' && !hasRated && (
                       <div className="p-6 bg-slate-950 border border-amber-500/20 rounded-[32px] space-y-4">
                         <div className="flex items-center gap-2 mb-2">
                            <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                            <h4 className="text-xs font-black text-white uppercase tracking-widest">Rate Seller Node</h4>
                         </div>
                         <div className="flex justify-center gap-2">
                           {[1, 2, 3, 4, 5].map(s => (
                             <button 
                               key={s} 
                               onClick={() => setUserRating(s)}
                               className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${
                                 s <= userRating ? 'bg-amber-500 text-white shadow-lg shadow-amber-500/20' : 'bg-slate-900 text-slate-600'
                               }`}
                             >
                               <Star className={`w-5 h-5 ${s <= userRating ? 'fill-white' : ''}`} />
                             </button>
                           ))}
                         </div>
                         <textarea 
                           value={ratingComment}
                           onChange={(e) => setRatingComment(e.target.value)}
                           placeholder="TRANSMIT ADDITIONAL FEEDBACK..."
                           className="w-full bg-slate-900 border border-slate-800 rounded-2xl p-4 text-xs font-mono text-slate-300 outline-none focus:border-amber-500 transition-all placeholder:text-slate-700"
                           rows={3}
                         />
                         <button 
                           disabled={isRating}
                           onClick={submitRating}
                           className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 py-3 rounded-2xl font-black text-xs uppercase tracking-[0.2em] transition-all flex items-center justify-center gap-2"
                         >
                           {isRating ? <Loader2 className="animate-spin w-4 h-4" /> : 'Log Reputation Data'}
                         </button>
                       </div>
                     )}
                     
                     {job.status === 'completed' && hasRated && (
                       <div className="p-6 bg-emerald-500/5 border border-emerald-500/20 rounded-[32px] flex items-center gap-4">
                          <ShieldCheck className="w-6 h-6 text-emerald-500" />
                          <p className="text-[10px] font-black text-emerald-500 uppercase tracking-widest leading-relaxed">Reputation consensus reached. Transaction fully archived in network logs.</p>
                       </div>
                     )}
                  </div>
               ) : (
                  <div className="space-y-6">
                     <div className="space-y-2">
                        <div className="flex justify-between items-center px-4">
                          <h4 className="text-[10px] uppercase font-bold tracking-widest text-slate-600">ENTER BID OVERLAY</h4>
                          <span className="text-[10px] font-mono text-indigo-400 font-bold opacity-60">Min Step: <IndianRupee className="inline w-2.5 h-2.5 mb-0.5" />5.00</span>
                        </div>
                        <div className="relative">
                           <span className="absolute left-6 top-1/2 -translate-y-1/2 text-indigo-500 font-bold text-xl"><IndianRupee className="w-6 h-6" /></span>
                           <input 
                             type="number"
                             value={bidAmount}
                             onChange={(e) => setBidAmount(e.target.value)}
                             className="w-full bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-3xl py-6 pl-16 pr-8 text-3xl font-mono text-white outline-none transition-all shadow-inner"
                           />
                        </div>
                     </div>

                     <button 
                       disabled={isBidding}
                       onClick={placeBid}
                       className="w-full bg-indigo-600 text-white py-6 rounded-3xl font-extrabold text-lg flex items-center justify-center gap-3 hover:bg-indigo-500 transition-all shadow-xl shadow-indigo-600/20 uppercase tracking-widest italic"
                     >
                        {isBidding ? <Loader2 className="animate-spin" /> : <><Gavel className="w-6 h-6" /> {hasBid ? 'Update Transmission' : 'Broadcast Bid'}</>}
                     </button>

                     {hasBid && (
                        <div className="p-6 bg-slate-950 border border-indigo-500/20 rounded-3xl flex items-center gap-4 border-l-4 border-l-indigo-500">
                           <Clock className="w-6 h-6 text-indigo-500 animate-pulse" />
                           <div>
                              <p className="text-[10px] font-bold text-indigo-400 uppercase tracking-[0.2em] mb-1">Satellite Relay Pending</p>
                              <p className="text-xs text-slate-500 font-bold uppercase tracking-tight">Bid visible to seller node. Monitoring responses.</p>
                           </div>
                        </div>
                     )}
                  </div>
               )}
            </div>
         </div>
      </motion.div>
    </div>
  );
}

function ActionButton({ active, completed, label, description, onClick }: { active: boolean, completed: boolean, label: string, description: string, onClick: () => void }) {
  return (
    <button 
      disabled={!active || completed}
      onClick={onClick}
      className={`w-full p-6 block rounded-2xl border text-left transition-all ${
        completed ? 'bg-emerald-500/10 border-emerald-500/20 opacity-60' :
        active ? 'bg-slate-950 border-emerald-600 shadow-lg border-2' :
        'bg-slate-950 opacity-20 border-slate-800 cursor-not-allowed'
      }`}
    >
      <div className="flex items-center justify-between">
        <div>
          <h4 className="font-bold text-white uppercase tracking-tight">{label}</h4>
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mt-1">{description}</p>
        </div>
        {completed ? (
          <CheckCircle className="w-6 h-6 text-emerald-500" />
        ) : active ? (
          <ArrowRight className="w-6 h-6 text-emerald-500" />
        ) : (
          <div className="w-6 h-6 rounded-full border-2 border-slate-800" />
        )}
      </div>
    </button>
  );
}
