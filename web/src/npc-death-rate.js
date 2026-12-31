export function npcDeathPlaybackRate(enemy){
  if(!(enemy?.hp<=0)||enemy.id>=128||enemy.isBaseObjective||enemy.isBaseMercenary||enemy.team===3||enemy.isObject)return 1;
  return enemy.state==='dying'?1.35:enemy.state==='death'?1.8:1;
}
