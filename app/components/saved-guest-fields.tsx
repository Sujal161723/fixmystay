"use client";

import { useState } from "react";

type Guest={id:string;full_name:string;phone:string};
export function SavedGuestFields({guests}:{guests:Guest[]}) {
 const [selected,setSelected]=useState("");
 const [name,setName]=useState("");
 const [phone,setPhone]=useState("");
 function choose(id:string) {
  setSelected(id);const guest=guests.find(item=>item.id===id);
  if(guest){setName(guest.full_name);setPhone(guest.phone);}
  else {setName("");setPhone("");}
 }
 return <>
  {guests.length>0&&<label>Use saved guest<select value={selected} onChange={e=>choose(e.target.value)}><option value="">Enter guest details manually</option>{guests.map(g=><option key={g.id} value={g.id}>{g.full_name} · {g.phone}</option>)}</select></label>}
  <label>Guest name<input name="guest_name" required minLength={2} value={name} onChange={e=>setName(e.target.value)}/></label>
  <label>Mobile number<input name="guest_phone" inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} required value={phone} onChange={e=>setPhone(e.target.value)}/></label>
 </>;
}
