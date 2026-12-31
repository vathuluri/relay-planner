import {authStore} from '../../server/relay-identity.mjs';
// Only expired records are removed; account revocation epochs are retained.
export default async()=>{
 const store=authStore();let removed=0,checked=0;
 for await(const page of store.list({paginate:true})){
  for(const blob of page.blobs){
   if(++checked>1000)return new Response(null,{status:204});
   if(!/^(requests|sessions|limits)\//.test(blob.key))continue;
   const row=await store.getWithMetadata(blob.key,{type:'json',consistency:'strong'});
   if(row?.data?.expiresAt<=Date.now()){
    // Do not delete rate buckets still being updated. Their old expiry is already past
    // the bucket window; request/session expiry never increases.
    await store.delete(blob.key);removed++;
   }
  }
 }
 return new Response(null,{status:204});
};
export const config={schedule:'@daily'};
