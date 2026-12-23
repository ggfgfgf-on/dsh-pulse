import {inspectOutcome} from "../index.js"

const input={
  action:"outcomeProbe",
  sample:{
    context:{workspace:"demo",session:"s2",subject:"rowA",frame:"read1",revision:1},
    kind:"set",before:"old",wanted:"Ready",application:"Ready",file:"Ready",
    binding:"same",others:"same",dispatch:"uncertain",signal:"run"
  }
}
const result=inspectOutcome(input)
console.log(result.result+" / "+result.reason)
console.log(result.notice)
console.log("canResend:", result.canResend)
