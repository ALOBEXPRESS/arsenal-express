"use client"
import Link from 'next/link'
import {useEffect,useState} from 'react'
import {createClient} from '@/lib/supabase/client'
import {Logo} from './Logo'
export function HomeLogoLink(){
 const [loggedIn,setLoggedIn]=useState(false)
 useEffect(()=>{const client=createClient();void client.auth.getUser().then(({data})=>setLoggedIn(!!data.user));const {data}=client.auth.onAuthStateChange((_,session)=>setLoggedIn(!!session));return()=>data.subscription.unsubscribe()},[])
 return <Link href={loggedIn?'/dashboard':'/'} aria-label={loggedIn?'Arsenal Express — dashboard':'Arsenal Express — início'}><Logo/></Link>
}
