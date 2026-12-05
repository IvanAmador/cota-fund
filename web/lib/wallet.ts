export type RawLot={qty:bigint;acquiredAt:bigint};
export function montarCarteira(balance:bigint,released:bigint,lots:readonly RawLot[],lockupSeconds:bigint,nowSeconds:bigint){return {balance,released,locked:balance-released,lots:lots.map((l,index)=>{const liberaEm=l.acquiredAt+lockupSeconds;const restante=liberaEm>nowSeconds?liberaEm-nowSeconds:0n;return {...l,index:index+1,liberado:restante===0n,restante}})}}
export function envioDesabilitado(loading:boolean,qty:bigint,failures:readonly unknown[]){return loading||qty<=0n||failures.length>0}
