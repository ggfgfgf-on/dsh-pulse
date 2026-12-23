"""Capture adapter for repeated open/close cycles. Use with a Session.cpp build."""
from adapter import LiveCamera


class SessionCamera(LiveCamera):
    def __init__(self,dll):
        super().__init__(dll)
        self._close=self.lib.release_preview
        self._close.argtypes=[]
        self._close.restype=None

