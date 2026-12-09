// Preferências de tela do Atendimento (largura das colunas, painel aberto) e a quebra do celular.
// Saíram de src/routes/_authenticated/atendimento.tsx na divisão do arquivo (A48, 09/12/2026), sem mudança de código.
// Escolha do painel de detalhes (só preferência de tela; navegação privada ou armazenamento bloqueado não quebram nada).
export const lerPreferencia=(chave:string)=>{try{return window.localStorage.getItem(chave);}catch{return null;}};
export const guardarPreferencia=(chave:string,valor:string)=>{try{window.localStorage.setItem(chave,valor);}catch{/* sem armazenamento: vale só nesta sessão */}};
// Celular: lista e conversa em telas separadas (mesma quebra do styles.css e do useIsMobile).
export const noCelular=()=>typeof window!=='undefined'&&window.matchMedia('(max-width: 767px)').matches;
