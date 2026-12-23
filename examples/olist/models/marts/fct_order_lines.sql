-- 주문 상품 한 줄이 한 행이다. 매출 분석의 기준 표다.
-- 시맨틱 정의(semantic-definitions)의 order_lines 데이터셋과 같은 행 집합이다.
select
    oi.order_id,
    oi.order_item_id,
    oi.product_id,
    oi.seller_id,
    c.customer_unique_id,
    c.customer_state,
    s.seller_state,
    t.product_category_name_english as product_category,
    o.order_status,
    o.order_purchase_timestamp,
    oi.price,
    oi.freight_value
from {{ ref('order_items') }} as oi
left join {{ ref('orders') }} as o on o.order_id = oi.order_id
left join {{ ref('customers') }} as c on c.customer_id = o.customer_id
left join {{ ref('sellers') }} as s on s.seller_id = oi.seller_id
left join {{ ref('products') }} as p on p.product_id = oi.product_id
left join {{ ref('product_category_name_translation') }} as t
    on t.product_category_name = p.product_category_name
