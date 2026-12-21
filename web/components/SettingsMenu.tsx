"use client"
import Link from 'next/link'
import {Settings,KeyRound,ShieldCheck} from 'lucide-react'
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem} from '@/components/ui/dropdown-menu'
import {Button} from '@/components/ui/button'
export function SettingsMenu({isAdmin=false}:{isAdmin?:boolean}){
 return <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="text-sm font-normal text-muted-foreground hover:text-foreground"><Settings className="h-4 w-4"/> Configurações</Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem asChild><Link href="/settings/api-keys"><KeyRound className="mr-2 h-4 w-4"/>Chaves de API</Link></DropdownMenuItem>{isAdmin&&<DropdownMenuItem asChild><Link href="/admin/users"><ShieldCheck className="mr-2 h-4 w-4"/>Autorizar acessos</Link></DropdownMenuItem>}{isAdmin && <DropdownMenuItem asChild><Link href="/admin/heroku">Uso do Heroku</Link></DropdownMenuItem>}</DropdownMenuContent></DropdownMenu>
}
