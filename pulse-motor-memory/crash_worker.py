"""Hard exit at controlled boundaries. Test data only."""
import os
import sqlite3
import sys
from ledger import Ledger


def main(db, execution, boundary):
    ledger = Ledger(db)
    if boundary == 'before_prepare':
        os._exit(73)
    intent = ledger.prepare(execution, 1, 'target.b', 'set_value')
    if boundary == 'prepared':
        os._exit(73)

    def effect():
        if boundary == 'before_effect':
            os._exit(73)
        # Independent database: rolling back the ledger cannot undo this operation.
        with sqlite3.connect(db + '.fixture') as other:
            other.execute('INSERT INTO changes VALUES (1)')
        if boundary == 'after_effect':
            os._exit(73)
        return 'ack'

    ledger.dispatch(intent, effect)
    if boundary == 'before_receipt':
        os._exit(73)
    with sqlite3.connect(db + '.fixture') as other:
        if other.execute('SELECT count(*) FROM changes').fetchone()[0] != 1:
            raise RuntimeError('independent readback failed')
    ledger.reconcile(intent, 'verified')
    if boundary == 'after_receipt':
        os._exit(73)
    raise ValueError('unknown crash boundary')


if __name__ == '__main__':
    main(*sys.argv[1:])
