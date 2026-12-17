export function privateEmail(value:string) {
  const [name,domain] = value.split('@');
  return domain ? name.slice(0,1)+'•••@'+domain : 'Adresse indisponible';
}

export function matchesClient(q:string, user:{name:string,email:string}, plates:string[]) {
  const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  const term=normalize(q);
  const plate=term.replace(/[- ]/g,'');
  return [user.name,user.email].some(s=>normalize(s).includes(term)) ||
    Boolean(plate && plates.some(p=>normalize(p).replace(/[- ]/g,'').includes(plate)));
}

