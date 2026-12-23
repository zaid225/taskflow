import { useAuth } from '@clerk/react'
import { z } from 'zod'

export function usePrivateImageUpload(endpoint?:string){
  const {getToken}=useAuth()
  return async function upload(file:File,value:string,limit:number){
    if(!endpoint)throw new Error('Attachments are unavailable for this issue.')
    const referenceLength='\n![image]()\n'.length+36
    if(file.type!=='image/png'||file.size>1048576||value.length+referenceLength>limit)
      throw new Error('Use a PNG up to 1 MB and leave '+referenceLength+' characters for its reference.')
    try{
      const token=await getToken()
      if(!token)throw new Error()
      const res=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'image/png'},body:file,redirect:'error'})
      if(!res.ok)throw new Error()
      const id=z.uuid().parse((await res.json()).data.image)
      return value+'\n![image]('+id+')\n'
    }catch{
      throw new Error('Upload failed. Check storage and use a PNG no larger than 2048 pixels per side.')
    }
  }
}
