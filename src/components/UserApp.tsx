import React, { useState, useEffect, useRef } from 'react';
import { collection, query, where, onSnapshot, addDoc, doc, updateDoc, deleteDoc, orderBy, serverTimestamp } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType, checkQuotaExhausted } from '../firebase';
import { useAuth } from './AuthProvider';
import { analyzeScrapImage, ScrapAnalysis } from '../lib/gemini';
import { compressImage } from '../lib/imageUtils';
import { Camera, Plus, IndianRupee, MapPin, Loader2, ArrowRight, CheckCircle, Package, Clock, ShieldCheck, ChevronRight, Truck, Star, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { formatDistanceToNow } from 'date-fns';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';

// Fix for Leaflet default icon issues
const iconUrl = 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png';
const iconShadowUrl = 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png';

let DefaultIcon = L.icon({
    iconUrl: iconUrl,
    shadowUrl: iconShadowUrl,
    iconSize: [25, 41],
    iconAnchor: [12, 41]
});
L.Marker.prototype.options.icon = DefaultIcon;

interface Listing {
  id: string;
  creatorId: string;
  imageUrl: string;
  initialPrice: number;
  description: string;
  aiAnalysis?: ScrapAnalysis;
  status: 'pending' | 'bidding' | 'accepted' | 'on_the_way' | 'picked_up' | 'completed' | 'cancelled';
  cancellationReason?: string;
  paymentStatus?: 'unpaid' | 'pending' | 'paid';
  paymentAmount?: number;
  vendorId?: string;
  vendorLocation?: { lat: number; lng: number; lastUpdate: any };
  location: { lat: number; lng: number; address: string };
  createdAt: any;
  updatedAt: any;
}

interface Bid {
  id: string;
  listingId: string;
  vendorId: string;
  vendorName: string;
  amount: number;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: any;
}

export default function UserApp() {
  const { profile } = useAuth();
  const [listings, setListings] = useState<Listing[]>([]);
  const [showAddForm, setShowAddForm] = useState(false);
  const [selectedListing, setSelectedListing] = useState<Listing | null>(null);

  useEffect(() => {
    if (!profile) return;
    const q = query(
      collection(db, 'listings'), 
      where('creatorId', '==', profile.uid),
      orderBy('createdAt', 'desc')
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setListings(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Listing)));
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'listings');
    });
    return unsubscribe;
  }, [profile]);

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight text-white mb-1 uppercase italic">My Scrap Items / मेरी सामग्री</h2>
          <p className="text-slate-500 text-sm">List your items and get real-time bids from vendors.</p>
        </div>
        <button 
          onClick={() => setShowAddForm(true)}
          className="bg-emerald-600 text-white px-6 py-3 rounded-xl flex items-center gap-2 hover:bg-emerald-500 transition-all shadow-lg shadow-emerald-500/10 font-bold"
        >
          <Plus className="w-5 h-5" />
          <span>New Listing / नई लिस्टिंग</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <AnimatePresence>
          {listings.map(listing => (
            <ListingCard 
              key={listing.id} 
              listing={listing} 
              onClick={() => setSelectedListing(listing)} 
            />
          ))}
        </AnimatePresence>
        {listings.length === 0 && !showAddForm && (
          <div className="col-span-full py-20 bg-white rounded-[32px] border border-dashed border-black/10 flex flex-col items-center justify-center text-center px-4">
            <Package className="w-12 h-12 text-black/10 mb-4" />
            <h3 className="text-xl font-serif text-black/40">No listings yet / अभी तक कोई लिस्टिंग नहीं</h3>
            <p className="text-black/30 text-sm mt-1 max-w-xs">Start by uploading a photo of your scrap.</p>
          </div>
        )}
      </div>

      <AnimatePresence>
        {showAddForm && (
          <AddListingModal onClose={() => setShowAddForm(false)} />
        )}
        {selectedListing && (
          <ListingDetailsModal 
            listing={selectedListing} 
            onClose={() => setSelectedListing(null)} 
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function ListingCard({ listing, onClick }: { listing: Listing; onClick: () => void; key?: React.Key }) {
  const statusColors = {
    pending: 'bg-yellow-500/10 text-yellow-700 border-yellow-500/20',
    bidding: 'bg-blue-500/10 text-blue-700 border-blue-500/20',
    accepted: 'bg-indigo-500/10 text-indigo-700 border-indigo-500/20',
    on_the_way: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20 animate-pulse',
    picked_up: 'bg-orange-500/10 text-orange-700 border-orange-500/20',
    completed: 'bg-green-500/10 text-green-700 border-green-500/20',
    cancelled: 'bg-red-500/10 text-red-700 border-red-500/20'
  } as const;

  return (
    <motion.div 
      layoutId={`card-${listing.id}`}
      onClick={onClick}
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      className="bg-slate-900 rounded-[32px] overflow-hidden border border-slate-800 shadow-xl hover:shadow-emerald-500/5 transition-all cursor-pointer group"
    >
      <div className="aspect-[4/3] relative overflow-hidden">
        <img 
          src={listing.imageUrl} 
          alt={listing.description} 
          className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700" 
          referrerPolicy="no-referrer"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-900 via-transparent to-transparent opacity-60"></div>
        <div className={`absolute top-4 right-4 px-3 py-1 rounded-lg text-[10px] uppercase font-bold tracking-widest border backdrop-blur-md ${statusColors[listing.status]}`}>
          {listing.status.replace('_', ' ')}
        </div>
      </div>
      <div className="p-6">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-lg text-white tracking-tight">{listing.description || 'कबाड़ सामग्री (Scrap Material)'}</h3>
            <span className="font-mono text-emerald-400 text-lg flex items-center gap-0.5"><IndianRupee className="w-4 h-4" />{listing.initialPrice}</span>
          </div>
        <div className="flex items-center gap-2 text-slate-500 text-xs mb-4">
          <Clock className="w-3 h-3 text-emerald-500" />
          <span>{listing.createdAt?.seconds ? formatDistanceToNow(listing.createdAt.toDate()) + ' ago' : 'Just now'}</span>
        </div>
        {listing.status === 'bidding' && (
          <div className="pt-4 border-t border-slate-800 flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-widest font-bold text-emerald-400 animate-pulse">Live Bidding</span>
            <ChevronRight className="w-4 h-4 text-emerald-500" />
          </div>
        )}
      </div>
    </motion.div>
  );
}

const PLACEHOLDER_IMAGE = "https://images.unsplash.com/photo-1532187875605-183881249cd7?q=80&w=2670&auto=format&fit=crop";

function AddListingModal({ onClose }: { onClose: () => void }) {
  const { profile } = useAuth();
  const [step, setStep] = useState(1);
  const [image, setImage] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<ScrapAnalysis | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [price, setPrice] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSkipImage = () => {
    setImage(PLACEHOLDER_IMAGE);
    setAnalysis({
      type: 'General Scrap',
      estimatedValue: 100,
      weight: 'Approx 1kg',
      description: 'Mixed scrap material'
    });
    setPrice('100');
    setStep(2);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Reset previous states to avoid stale data
    setImage(null);
    setAnalysis(null);
    setPrice('');
    
    console.log(`[Upload] File selected: ${file.name} (${(file.size / 1024).toFixed(2)} KB)`);

    const reader = new FileReader();
    reader.onloadend = async () => {
      console.log("[Upload] File read successfully, starting pipeline...");
      try {
        const rawBase64 = reader.result as string;
        setIsAnalyzing(true);

        // Compress image before sending to AI and storing in Firestore
        console.log("[Upload] Starting image compression...");
        console.time("compression");
        // Using 800px for safe Firestore storage and good AI results
        const compressedBase64 = await compressImage(rawBase64, 800, 0.5); 
        console.timeEnd("compression");
        console.log(`[Upload] Compression complete. Final size: ${(compressedBase64.length / 1024).toFixed(2)} KB`);
        
        if (!compressedBase64.startsWith('data:image/jpeg')) {
          console.warn("[Upload] Compression result is not a JPEG data URL, adjusting...");
        }

        // 1. Set the state with the compressed image immediately
        setImage(compressedBase64);
        // 2. Transistion to preview step
        setStep(2);
        
        // 3. Perform AI analysis
        console.log("[Upload] Invoking AI analysis service...");
        console.time("analysis");
        try {
          const result = await analyzeScrapImage(compressedBase64);
          console.timeEnd("analysis");
          console.log("[Upload] AI analysis result received:", result);
          setAnalysis(result);
          setPrice(result.estimatedValue.toString());
          toast.success("AI Analysis Complete / एआई विश्लेषण पूर्ण");
        } catch (analysisErr: any) {
          console.timeEnd("analysis");
          console.error("[Upload] AI analysis failed:", analysisErr);
          toast.error(`AI Analysis Error: ${analysisErr.message || 'Unknown error'}`);
          // Don't reset everything, just let user fill manually
          setAnalysis(null);
        }
      } catch (err: any) {
        console.error("[Upload] Critical error in image processing pipeline:", err);
        toast.error(`Critical error: ${err.message || 'Image processing failed'}`);
        // Reset to step 1 if we can't even get the image
        setStep(1);
        setImage(null);
      } finally {
        console.log("[Upload] Pipeline finished");
        setIsAnalyzing(false);
      }
    };
    reader.onerror = () => {
      console.error("[Upload] FileReader error encountered");
      toast.error("Failed to read file from your device.");
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async () => {
    if (!profile) return;
    
    if (!image || !image.startsWith('data:image/')) {
      console.warn("[Submit] Attempted to submit with invalid image data:", image?.slice(0, 50));
      toast.error("Invalid image path. Please re-upload your photo.");
      setStep(1);
      return;
    }

    if (!price || Number(price) <= 0) {
      console.warn("[Submit] Attempted to submit with invalid price:", price);
      toast.error("Please enter a valid price greater than 0.");
      return;
    }

    setIsSubmitting(true);
    
    if (checkQuotaExhausted()) {
      toast.error("System quota is exceeded. Writes are currently blocked.");
      setIsSubmitting(false);
      return;
    }

    console.log("[Submit] Starting submission process...");
    
    try {
      // 1. Get current location
      let lat = 28.6139; // Default fallback (New Delhi)
      let lng = 77.2090;
      let address = 'Current Location';

      try {
        console.log("[Submit] Requesting geolocation...");
        const position = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, { 
            enableHighAccuracy: true, 
            timeout: 5000, 
            maximumAge: 0 
          });
        });
        lat = position.coords.latitude;
        lng = position.coords.longitude;
        console.log("[Submit] Geolocation captured:", { lat, lng });
      } catch (geoErr) {
        console.warn("[Submit] Geolocation failed, using fallback:", geoErr);
        toast.info("Could not pinpoint exact location. Using default city center.");
      }

      // 2. Create the listing (Removed redundant user profile location update to save quota)
      console.log(`[Submit] Adding Firestore document. Final image length: ${image.length} chars`);
      const listingData = {
        creatorId: profile.uid,
        imageUrl: image,
        initialPrice: Number(price),
        description: analysis?.description || 'कबाड़ सामग्री (Scrap Item)',
        aiAnalysis: analysis || null,
        status: 'pending',
        location: {
          lat,
          lng,
          address: address
        },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };

      const docRef = await addDoc(collection(db, 'listings'), listingData);
      console.log("[Submit] Listing created successfully with ID:", docRef.id);
      
      toast.success("Listing deployed to network!");
      onClose();
    } catch (err: any) {
      console.error("[Submit] Critical failure during listing creation:", err);
      handleFirestoreError(err, OperationType.CREATE, 'listings');
    } finally {
      setIsSubmitting(false);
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
        initial={{ opacity: 0, scale: 0.9, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.9, y: 20 }}
        className="bg-slate-900 w-full max-w-lg rounded-[40px] relative z-10 overflow-hidden shadow-2xl border border-slate-800"
      >
        <div className="p-8">
          {step === 1 ? (
            <div className="text-center py-10">
              <div className="w-20 h-20 bg-slate-950 rounded-3xl flex items-center justify-center mx-auto mb-6 border border-slate-800">
                <Camera className="w-10 h-10 text-emerald-500" />
              </div>
              <h3 className="text-2xl font-bold text-white mb-2 uppercase tracking-tighter italic">Upload Scrap Photo</h3>
              <p className="text-slate-500 mb-8 max-w-xs mx-auto">Our logistics engine will automatically estimate value and material type.</p>
              <input type="file" ref={fileInputRef} onChange={handleFileChange} accept="image/*" className="hidden" />
              <div className="flex flex-col gap-3">
                <button 
                  onClick={() => fileInputRef.current?.click()}
                  className="bg-emerald-600 text-white px-10 py-4 rounded-xl font-bold hover:bg-emerald-500 transition-all shadow-lg shadow-emerald-500/20"
                >
                  Choose Photo
                </button>
                <button 
                  onClick={handleSkipImage}
                  className="text-slate-500 hover:text-white transition-colors text-xs font-bold uppercase tracking-widest py-2"
                >
                  Skip and use placeholder
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="aspect-video rounded-3xl overflow-hidden relative border border-slate-800">
                <img src={image!} alt="Preview" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                {isAnalyzing && (
                  <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm flex flex-col items-center justify-center text-white p-4">
                    <Loader2 className="w-8 h-8 animate-spin mb-4 text-emerald-500" />
                    <p className="text-xs uppercase tracking-[0.3em] font-bold text-emerald-400 mb-6">Processing Data / डेटा संसाधित किया जा रहा है...</p>
                    <button 
                      onClick={() => {
                        setIsAnalyzing(false);
                        setStep(1);
                        setImage(null);
                      }}
                      className="text-[10px] uppercase font-bold tracking-widest text-slate-500 hover:text-white transition-colors border border-slate-800 px-4 py-2 rounded-lg"
                    >
                      Cancel / रद्द करें
                    </button>
                  </div>
                )}
              </div>
              {!isAnalyzing && analysis && (
                <div className="bg-slate-950 p-6 rounded-3xl space-y-4 border border-slate-800">
                  <div className="flex justify-between items-start">
                    <div>
                      <h4 className="text-[10px] uppercase font-bold tracking-widest text-emerald-500/50 mb-2">SCANNED MATERIAL</h4>
                      <p className="font-bold text-white text-lg tracking-tight">{analysis.type}</p>
                    </div>
                    <div className="text-right">
                      <h4 className="text-[10px] uppercase font-bold tracking-widest text-emerald-500/50 mb-2">NET WEIGHT</h4>
                      <p className="font-mono text-white text-lg">{analysis.weight}</p>
                    </div>
                  </div>
                </div>
              )}
              <div className="space-y-2">
                <label className="text-[10px] uppercase font-bold tracking-widest text-slate-500 ml-4">ENTER ASKING PRICE (INR)</label>
                <div className="relative">
                  <span className="absolute left-6 top-1/2 -translate-y-1/2 text-emerald-500 font-bold transition-transform active:scale-110">
                    <IndianRupee className="w-4 h-4" />
                  </span>
                  <input type="number" value={price} onChange={(e) => setPrice(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-2xl py-5 pl-14 pr-8 focus:ring-2 focus:ring-emerald-500 text-2xl font-mono text-white" />
                </div>
              </div>
              <div className="pt-4">
                <button 
                  disabled={isSubmitting || isAnalyzing} onClick={handleSubmit}
                  className="w-full bg-emerald-600 text-white py-5 rounded-xl font-bold text-lg flex items-center justify-center gap-2 hover:bg-emerald-500 transition-all"
                >
                  {isSubmitting ? <Loader2 className="w-6 h-6 animate-spin" /> : <><CheckCircle className="w-6 h-6" /> Deploy Listing</>}
                </button>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}

function ListingDetailsModal({ listing, onClose }: { listing: Listing; onClose: () => void }) {
  const { profile } = useAuth();
  const [bids, setBids] = useState<Bid[]>([]);
  const [vendorProfile, setVendorProfile] = useState<any>(null);
  const [vendorRatings, setVendorRatings] = useState<Record<string, number>>({});
  const [rating, setRating] = useState(0);
  const [ratingComment, setRatingComment] = useState('');
  const [hoverRating, setHoverRating] = useState(0);
  const [submittingRating, setSubmittingRating] = useState(false);
  const [existingRating, setExistingRating] = useState<any>(null);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [imageExpanded, setImageExpanded] = useState(false);

  useEffect(() => {
    const q = query(collection(db, 'listings', listing.id, 'bids'), orderBy('amount', 'desc'));
    const unsubBids = onSnapshot(q, (snapshot) => {
      const bidList = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Bid));
      setBids(bidList);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, `listings/${listing.id}/bids`);
    });

    // Simple ratings listener - strictly for the specific vendor
    let unsubRatings = () => {};
    if (listing.vendorId) {
      unsubRatings = onSnapshot(query(collection(db, 'ratings'), where('vendorId', '==', listing.vendorId)), (snap) => {
        const scores = snap.docs.map(d => d.data().score);
        const average = scores.length > 0 ? scores.reduce((a: number, b: number) => a + b, 0) / scores.length : 0;
        setVendorRatings(prev => ({ ...prev, [listing.vendorId!]: average }));
      });
    }

    return () => {
      unsubBids();
      unsubRatings();
    };
  }, [listing.id]);

  useEffect(() => {
    if (listing.vendorId) {
      const unsubscribe = onSnapshot(doc(db, 'users', listing.vendorId), (docSnap) => {
        setVendorProfile(docSnap.data());
      });
      return unsubscribe;
    }
  }, [listing.vendorId]);

  useEffect(() => {
    if (listing.status === 'completed') {
      const unsubscribe = onSnapshot(doc(db, 'ratings', listing.id), (docSnap) => {
        if (docSnap.exists()) {
          setExistingRating(docSnap.data());
        }
      });
      return unsubscribe;
    }
  }, [listing.id, listing.status]);

  const submitRating = async () => {
    if (rating === 0 || !listing.vendorId) return;
    setSubmittingRating(true);
    try {
      await updateDoc(doc(db, 'ratings', listing.id), {
        listingId: listing.id,
        raterId: listing.creatorId,
        vendorId: listing.vendorId,
        score: rating,
        comment: ratingComment,
        createdAt: serverTimestamp()
      });
      toast.success("Rating submitted!");
    } catch (err: any) {
      handleFirestoreError(err, OperationType.WRITE, `ratings/${listing.id}`);
    } finally {
      setSubmittingRating(false);
    }
  };

  const acceptBid = async (bid: Bid) => {
    try {
      await updateDoc(doc(db, 'listings', listing.id), {
        status: 'accepted',
        vendorId: bid.vendorId,
        updatedAt: serverTimestamp()
      });
      await updateDoc(doc(db, 'listings', listing.id, 'bids', bid.id), {
        status: 'accepted'
      });
      toast.success("Bid accepted!");
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `listings/${listing.id}`);
    }
  };

  const handleCancelDeal = async (reason: string) => {
     try {
       await updateDoc(doc(db, 'listings', listing.id), {
         status: 'cancelled',
         cancellationReason: reason,
         updatedAt: serverTimestamp()
       });
       toast.success("Deal cancelled.");
       setShowCancelModal(false);
     } catch (err) {
       handleFirestoreError(err, OperationType.UPDATE, `listings/${listing.id}`);
     }
  };

  const handleDeleteListing = async () => {
    if (!window.confirm("Are you sure you want to delete this listing? This action cannot be undone.")) return;
    
    setIsDeleting(true);
    try {
      await deleteDoc(doc(db, 'listings', listing.id));
      toast.success("Listing deleted successfully.");
      onClose();
    } catch (err: any) {
      handleFirestoreError(err, OperationType.DELETE, `listings/${listing.id}`);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
      />
      <motion.div 
        layoutId={`card-${listing.id}`}
        className="bg-slate-900 w-full max-w-4xl h-[90vh] rounded-[40px] relative z-10 overflow-hidden shadow-2xl flex flex-col border border-slate-800"
      >
        {/* Top: Image/Map Header (Compact by default) */}
        <div 
          onClick={() => setImageExpanded(!imageExpanded)}
          className={`relative bg-slate-950 flex-shrink-0 transition-all duration-500 cursor-zoom-in group ${
            imageExpanded 
              ? "h-full absolute inset-0 z-50 w-full" 
              : "h-64 sm:h-80 w-full"
          }`}
        >
          {['on_the_way', 'picked_up'].includes(listing.status) && listing.vendorLocation ? (
            <LiveTracker 
              vendorLocation={listing.vendorLocation} 
              pickupLocation={listing.location} 
            />
          ) : (
            <img src={listing.imageUrl} alt="Scrap" className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-700" referrerPolicy="no-referrer" />
          )}
          <div className="absolute inset-x-0 bottom-0 top-1/2 bg-gradient-to-t from-slate-950 to-transparent"></div>
          
          <div className="absolute top-6 left-6 z-20 flex gap-2">
             <button onClick={(e) => { e.stopPropagation(); onClose(); }} className="w-12 h-12 bg-slate-900/80 backdrop-blur-md border border-slate-800 rounded-2xl flex items-center justify-center text-white shadow-xl hover:bg-slate-800 transition-all">
                <Plus className="w-6 h-6 rotate-45" />
             </button>
             
             {(profile?.role === 'admin' || (profile?.uid === listing.creatorId && ['pending', 'bidding'].includes(listing.status))) && (
               <button 
                 onClick={(e) => { e.stopPropagation(); handleDeleteListing(); }} 
                 disabled={isDeleting}
                 className="w-12 h-12 bg-red-900/80 backdrop-blur-md border border-red-800/50 rounded-2xl flex items-center justify-center text-red-500 shadow-xl hover:bg-red-800 transition-all disabled:opacity-50"
                 title="Delete Listing"
               >
                 {isDeleting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Trash2 className="w-5 h-5" />}
               </button>
             )}
          </div>

          {!imageExpanded && (
            <div className="absolute bottom-6 left-6 right-6 p-4 sm:p-6 bg-slate-900/40 backdrop-blur-md rounded-3xl border border-white/10 text-white z-10 transition-opacity duration-300">
              <h3 className="text-lg sm:text-xl font-bold tracking-tight mb-1">{listing.description}</h3>
              <p className="text-slate-400 text-[10px] sm:text-xs flex items-center gap-1 font-mono uppercase tracking-widest">
                <MapPin className="w-3 h-3 text-emerald-500" /> {listing.location.address}
              </p>
            </div>
          )}

          {imageExpanded && (
            <div className="absolute bottom-10 left-1/2 -translate-x-1/2 px-6 py-2 bg-slate-900/80 backdrop-blur-md rounded-full text-white text-[10px] font-bold uppercase tracking-widest border border-white/10 z-20">
               Click to minimize asset view
            </div>
          )}
        </div>

        {/* Bottom: Scrollable Content */}
        <div className={`flex-1 p-6 sm:p-8 flex flex-col min-h-0 bg-slate-900 overflow-y-auto transition-opacity duration-300 ${
           imageExpanded ? "opacity-0 pointer-events-none" : "opacity-100"
        }`}>
          <div className="flex justify-between items-center mb-8 sticky top-0 bg-slate-900 z-10 py-2 border-b border-slate-800/50">
            <h4 className="text-[10px] uppercase font-bold tracking-[0.2em] text-emerald-500 underline decoration-2 underline-offset-4">LOGISTICS FEED / रसद फ़ीड</h4>
            <div className="flex items-center gap-3">
               <span className="text-[8px] font-black uppercase text-slate-600 tracking-widest">{format(listing.createdAt?.toDate?.() || new Date(), 'PPp')}</span>
            </div>
          </div>

          <div className="space-y-6 flex-1">
            {listing.status === 'pending' || listing.status === 'bidding' ? (
              <div className="space-y-4">
                {bids.map(bid => (
                  <div key={bid.id} className="p-6 rounded-2xl border border-slate-800 flex flex-col bg-slate-950/50 shadow-lg">
                    <div className="flex justify-between items-center mb-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-indigo-500/20 rounded-lg flex items-center justify-center text-indigo-400 text-xs font-bold">{bid.vendorName.charAt(0)}</div>
                        <div>
                          <p className="font-bold text-sm text-white tracking-tight">{bid.vendorName}</p>
                          <div className="flex items-center gap-1">
                            <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                            <span className="text-[10px] font-bold text-amber-500">{vendorRatings[bid.vendorId]?.toFixed(1) || 'NEW'}</span>
                            <span className="text-slate-800 mx-1">|</span>
                            <p className="text-[10px] uppercase font-bold tracking-widest text-slate-500">Verified Bidder</p>
                          </div>
                        </div>
                      </div>
                      <p className="text-2xl font-mono text-emerald-400 flex items-center gap-1"><IndianRupee className="w-5 h-5" />{bid.amount}</p>
                    </div>
                    <button onClick={() => acceptBid(bid)} className="w-full bg-emerald-600 text-white py-3 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-emerald-500 transition-all shadow-lg shadow-emerald-500/10">Accept Deal / सौदा स्वीकार करें <ArrowRight className="w-4 h-4" /></button>
                  </div>
                ))}
                {bids.length === 0 && <div className="flex flex-col items-center justify-center h-40 text-slate-700"><Clock className="w-8 h-8 mb-4 animate-pulse text-emerald-500/20" /><p className="text-[10px] font-bold uppercase tracking-[0.2em]">Synchronizing Bids...</p></div>}
              </div>
            ) : listing.status === 'cancelled' ? (
              <div className="p-6 bg-red-500/10 border border-red-500/20 rounded-3xl text-center space-y-4">
                 <div className="w-16 h-16 bg-red-500/20 rounded-full flex items-center justify-center mx-auto text-red-500">
                    <Plus className="w-8 h-8 rotate-45" />
                 </div>
                 <h4 className="text-xl font-bold text-red-400 uppercase italic">Deal Cancelled / सौदा रद्द</h4>
                 <p className="text-xs text-slate-500 leading-relaxed uppercase tracking-widest font-bold">Reason: {listing.cancellationReason}</p>
                 <p className="text-[10px] text-slate-600">This node has been decommissioned. Please create a new listing if you wish to retry.</p>
              </div>
            ) : (
              <div className="space-y-8">
                <div className="p-6 bg-emerald-500/10 rounded-2xl border border-emerald-500/20 flex flex-col gap-4">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 bg-emerald-500 rounded-xl flex items-center justify-center text-slate-900">
                       {listing.status === 'on_the_way' ? <Truck className="w-7 h-7 animate-bounce" /> : <ShieldCheck className="w-7 h-7" />}
                    </div>
                    <div>
                      <p className="text-sm font-bold text-white uppercase tracking-tight">
                        {listing.status === 'on_the_way' ? 'Courier In Transit' : 'Contract Finalized'}
                      </p>
                      <p className="text-xs text-emerald-400/80 uppercase tracking-widest font-bold">
                        {listing.status === 'on_the_way' ? 'Watch movement in live tracker' : 'Awaiting Physical Asset Retrieval'}
                      </p>
                    </div>
                  </div>
                  
                  {/* Cancel Button - Only before pickup */}
                  {(listing.status === 'accepted' || listing.status === 'on_the_way') && (
                    <button 
                      onClick={() => setShowCancelModal(true)}
                      className="mt-2 text-[10px] uppercase font-bold tracking-widest text-red-500/50 hover:text-red-500 transition-colors border border-red-500/10 py-2 rounded-lg"
                    >
                      Cancel Deal
                    </button>
                  )}
                </div>

                {vendorProfile && (
                  <div className="space-y-4">
                    <h4 className="text-[10px] uppercase font-bold tracking-widest text-slate-600">Active Courier</h4>
                    <div className="flex items-center gap-4 p-4 rounded-2xl border border-slate-800 bg-slate-950/50">
                      {vendorProfile.avatar ? <img src={vendorProfile.avatar} className="w-12 h-12 rounded-xl border border-slate-700 shadow-sm" referrerPolicy="no-referrer" /> : <div className="w-12 h-12 bg-indigo-500/20 rounded-xl flex items-center justify-center text-indigo-400 font-bold">V</div>}
                      <div className="flex-1">
                        <p className="font-bold text-white text-sm">{vendorProfile.name}</p>
                        <p className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">Courier ID: {listing.vendorId?.slice(-6)}</p>
                      </div>
                    </div>
                    <div className="space-y-4 pt-4">
                      <h4 className="text-[10px] uppercase font-bold tracking-widest text-slate-600">Economy Status</h4>
                      {listing.paymentStatus === 'pending' ? (
                        <div className="p-6 bg-amber-500/10 border border-amber-500/20 rounded-2xl space-y-4">
                           <div className="flex justify-between items-center">
                              <p className="text-xs font-bold text-amber-500 uppercase tracking-widest">Payment Verification</p>
                              <p className="text-xl font-mono text-white flex items-center gap-1"><IndianRupee className="w-4 h-4" />{listing.paymentAmount}</p>
                           </div>
                           <p className="text-[10px] text-slate-400 font-bold leading-relaxed">Vendor has recorded a final pickup value. Please confirm receipt of funds to finalize the transaction node.</p>
                           <button 
                             onClick={async () => {
                               try {
                                 await updateDoc(doc(db, 'listings', listing.id), { paymentStatus: 'paid', status: 'completed' });
                                 toast.success("Transaction finalized!");
                               } catch (err) {
                                 toast.error("Finalization failed.");
                               }
                             }}
                             className="w-full bg-amber-500 text-slate-950 py-3 rounded-xl font-bold uppercase tracking-widest text-[10px] hover:bg-amber-400 transition-all"
                           >
                             Confirm Payment Received
                           </button>
                        </div>
                      ) : listing.paymentStatus === 'paid' ? (
                        <div className="space-y-4">
                          <div className="p-6 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl flex items-center justify-between">
                             <div>
                                <p className="text-[10px] font-bold text-emerald-500 uppercase tracking-[0.2em]">Asset Transferred</p>
                                <p className="text-xl font-mono text-white flex items-center gap-1"><IndianRupee className="w-4 h-4" />{listing.paymentAmount}</p>
                             </div>
                             <div className="w-10 h-10 bg-emerald-500 rounded-lg flex items-center justify-center text-slate-900"><CheckCircle className="w-6 h-6" /></div>
                          </div>

                          {listing.status === 'completed' && (
                            <div className="pt-6 mt-6 border-t border-slate-800 space-y-4">
                              <h4 className="text-[10px] uppercase font-bold tracking-widest text-slate-600">Rate Your Experience</h4>
                              {existingRating ? (
                                <div className="bg-slate-950 p-4 rounded-2xl flex items-center justify-between border border-emerald-500/20">
                                  <span className="text-xs text-slate-400 font-bold uppercase tracking-tight">Your Rating</span>
                                  <div className="flex gap-1">
                                    {[1, 2, 3, 4, 5].map((s) => (
                                      <Star key={s} className={`w-4 h-4 ${s <= existingRating.score ? 'text-amber-500 fill-amber-500' : 'text-slate-800'}`} />
                                    ))}
                                  </div>
                                </div>
                              ) : (
                                <div className="space-y-4">
                                  <div className="flex justify-center gap-2">
                                    {[1, 2, 3, 4, 5].map((s) => (
                                      <button
                                        key={s}
                                        onMouseEnter={() => setHoverRating(s)}
                                        onMouseLeave={() => setHoverRating(0)}
                                        onClick={() => setRating(s)}
                                        className="p-1 transition-transform active:scale-90"
                                      >
                                        <Star 
                                          className={`w-8 h-8 transition-colors ${
                                            s <= (hoverRating || rating) 
                                              ? 'text-amber-500 fill-amber-500' 
                                              : 'text-slate-800'
                                          }`} 
                                        />
                                      </button>
                                    ))}
                                  </div>
                                  <textarea 
                                    placeholder="APPEND TEXTUAL LOGS (OPTIONAL)..."
                                    value={ratingComment}
                                    onChange={(e) => setRatingComment(e.target.value)}
                                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest outline-none focus:border-indigo-500 min-h-[80px]"
                                  />
                                  <button
                                    disabled={rating === 0 || submittingRating}
                                    onClick={submitRating}
                                    className="w-full bg-indigo-600 text-white py-3 rounded-xl font-bold text-[10px] uppercase tracking-widest hover:bg-indigo-500 transition-all disabled:opacity-50"
                                  >
                                    {submittingRating ? <Loader2 className="animate-spin w-4 h-4 mx-auto" /> : 'Log Rating to Chain'}
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="p-4 bg-slate-950 border border-slate-800 rounded-2xl flex items-center gap-3">
                           <Clock className="w-4 h-4 text-slate-600" />
                           <p className="text-[10px] font-bold text-slate-600 uppercase tracking-widest">Awaiting vendor appraisal...</p>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </motion.div>

      <AnimatePresence>
        {showCancelModal && (
          <CancellationModal 
            onClose={() => setShowCancelModal(false)}
            onConfirm={handleCancelDeal}
          />
        )}
      </AnimatePresence>
    </div>
  );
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
          <Popup>Pickup Asset Location</Popup>
        </Marker>
        <Marker position={vendorPos}>
          <Popup>Courier Real-time Node</Popup>
        </Marker>
        <UpdateMapCenter center={vendorPos} />
      </MapContainer>
      <div className="absolute top-4 left-4 z-[400] bg-emerald-500 text-slate-950 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest flex items-center gap-2 border-2 border-slate-900 shadow-xl">
        <div className="w-2 h-2 bg-slate-950 rounded-full animate-ping" />
        Live Satellite Relay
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

function CancellationModal({ onClose, onConfirm }: { onClose: () => void, onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  const reasons = [
    'Found a better deal locally',
    'Item no longer available',
    'Vendor is taking too long',
    'Scheduled pickup time conflict',
    'Changed my mind'
  ];

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
      <motion.div 
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.9 }}
        className="bg-slate-900 border border-red-500/20 w-full max-w-sm rounded-[32px] p-8 space-y-6 shadow-2xl"
      >
        <h3 className="text-xl font-bold text-white uppercase italic tracking-tight">Reason for Cancellation</h3>
        <p className="text-xs text-slate-500 uppercase tracking-widest font-bold leading-relaxed">Protocol requires a justification to update the market chain.</p>
        
        <div className="space-y-2">
          {reasons.map(r => (
            <button 
              key={r}
              onClick={() => setReason(r)}
              className={`w-full text-left px-4 py-3 rounded-xl border text-[10px] font-bold uppercase tracking-widest transition-all ${
                reason === r ? 'bg-red-500 text-white border-red-400' : 'bg-slate-950 text-slate-400 border-slate-800 hover:border-slate-700'
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        <div className="flex gap-4 pt-4">
          <button onClick={onClose} className="flex-1 text-slate-500 font-bold uppercase text-[10px] tracking-widest">Back</button>
          <button 
            disabled={!reason}
            onClick={() => onConfirm(reason)}
            className="flex-1 bg-red-600 text-white py-4 rounded-xl font-extrabold uppercase text-[10px] tracking-widest hover:bg-red-500 transition-all disabled:opacity-50"
          >
            Confirm Termination
          </button>
        </div>
      </motion.div>
    </div>
  );
}
