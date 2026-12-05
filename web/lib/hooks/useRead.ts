"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {createLatest} from "@/lib/latest-request";
export function useRead<T>(read:()=>Promise<T>,deps:readonly unknown[]=[]){const [data,setData]=useState<T>(),[error,setError]=useState<unknown>(),[loading,setLoading]=useState(true);const latest=useRef(createLatest());const readRef=useRef(read);readRef.current=read;const reload=useCallback(async()=>{const current=latest.current();setLoading(true);setError(undefined);try{const value=await readRef.current();if(current())setData(value)}catch(e){if(current())setError(e)}finally{if(current())setLoading(false)}},deps);useEffect(()=>{void reload();return ()=>{latest.current()}},[reload]);return {data,error,loading,reload}}
