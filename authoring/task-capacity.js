// Storage ceilings bound a single in-memory graph. They do not grant a read or an input.
export const flowSlots=Object.freeze([..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"])
export const taskCap=Object.freeze({fixedSteps:48,batch:16,windowPages:16,memory:256,drafts:32,memoryBytes:34000,nodes:128,stages:32,goals:48,queued:64,queuedBytes:65536,history:12,
  waitMs:18000,counter:2147483647,serialized:262144,grantReads:4096,windowItems:227,sceneItems:5902,idleMs:15*60*1000})

// A grant is counted once. Planning, polling status or rolling back a change cannot refill it.
export function reserveCapacity(board,channel){
  const size=board.nodes.size+board.archive.length
  const goals=board.objective?.goals.length??0
  board.readLimit=Math.max(board.readLimit,96,6*size+2*goals)
  board.offerLimit=Math.max(board.offerLimit,32,3*size)
  if(channel?.available&&channel.allocation&&board.allocation!==channel.allocation){
    board.allocation=channel.allocation
    board.readLimit=Math.max(board.readLimit,board.reads+channel.remainingReads)
    board.offerLimit=Math.max(board.offerLimit,board.offers+Math.ceil(channel.remainingReads/2))
  }
  board.readLimit=Math.min(taskCap.counter,board.readLimit);board.offerLimit=Math.min(taskCap.counter,board.offerLimit)
}
