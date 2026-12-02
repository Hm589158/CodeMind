<map version="1.0.1">
<node TEXT="Bank">
  <node TEXT="class Account">
    <node TEXT="owner: str"/>
    <node TEXT="balance: float = 0.0"/>
    <node TEXT="deposit(amount: float)">
      <node TEXT="if amount &lt;= 0">
        <node TEXT="throw &quot;Amount must be positive&quot;"/>
      </node>
      <node TEXT="self.balance += amount"/>
    </node>
    <node TEXT="withdraw(amount: float)">
      <node TEXT="if amount &gt; self.balance">
        <node TEXT="throw &quot;Insufficient funds&quot;"/>
      </node>
      <node TEXT="self.balance -= amount"/>
    </node>
  </node>
  <node TEXT="acc = Account(&quot;Mona&quot;)"/>
  <node TEXT="acc.deposit(100)"/>
  <node TEXT="try">
    <node TEXT="acc.withdraw(500)"/>
    <node TEXT="catch Exception e">
      <node TEXT="🖨 print(&quot;Error:&quot;, e)"/>
    </node>
  </node>
  <node TEXT="🖨 print(&quot;Balance:&quot;, acc.balance)"/>
</node>
</map>
