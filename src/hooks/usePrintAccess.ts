import {useEffect,useState} from "react";
import {useAuth} from "./useAuth";
import {battleV2HttpOrigin} from "../transport/http/battleV2Http";
import {ORDINARY_CARD_VARIANT_ACCESS,type CardVariantAccess} from "../utils/cardVariants";

export const lookChanged="hra:appearance";
export function usePrintAccess(){
  const {session}=useAuth();
  const [owner,set]=useState<{id:string;access:CardVariantAccess}>();
  const id=session?.user?.id;
  const token=session?.access_token;
  useEffect(()=>{
    set(undefined);
    if(!id||!token)return;
    let ticket=0;
    const check=async()=>{
      const n=++ticket;
      try{
        const result=await fetch(battleV2HttpOrigin()+"/api/print-access",{redirect:"error",headers:{Authorization:"Bearer "+token}});
        if(!result.ok)throw Error();
        const {canUsePremiumVariants,shop}=await result.json();
        if(ticket===n)set({id,access:{canUsePremiumVariants:canUsePremiumVariants===true,shop}});
      }catch{if(ticket===n)set(undefined);}
    };
    void check();
    window.addEventListener("focus",check);
    window.addEventListener(lookChanged,check);
    return ()=>{ticket++;window.removeEventListener(lookChanged,check);window.removeEventListener("focus",check);};
  },[id,token]);
  return owner&&owner.id===id?owner.access:ORDINARY_CARD_VARIANT_ACCESS;
}
