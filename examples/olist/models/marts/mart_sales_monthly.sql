-- 월별 매출. 매출의 뜻은 시맨틱 정의의 revenue 지표와 같다 —
-- 취소(canceled)·판매 불가(unavailable) 주문을 뺀 상품 가격의 합.
select
    cast(date_trunc('MONTH', order_purchase_timestamp) as date) as order_month,
    count(distinct order_id) as order_count,
    count(*) as item_count,
    sum(price) as revenue,
    sum(freight_value) as freight
from {{ ref('fct_order_lines') }}
where order_status not in ('canceled', 'unavailable')
group by 1
