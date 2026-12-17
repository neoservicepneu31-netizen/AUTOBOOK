import {cloud} from './cloudService';
export const emailService={
  send: (uid:string,email:string,text:string,invite=false)=>cloud.manager('mail',{uid,email,text,invite})
};
